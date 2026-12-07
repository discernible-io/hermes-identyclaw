"""send_rodit_webhook tool — signs and delivers via auth sidecar."""

from __future__ import annotations

import ipaddress
import json
import logging
import socket
from typing import Any
from urllib.parse import urlparse

logger = logging.getLogger(__name__)


def _hooks_available() -> bool:
    return True


def _is_blocked_ip(ip: ipaddress._BaseAddress) -> bool:
    return bool(
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_reserved
        or ip.is_multicast
        or ip.is_unspecified
    )


def assert_safe_https_url(url: str) -> str:
    """Accept only https:// to public hosts (resolve, then check)."""
    raw = (url or "").strip()
    parsed = urlparse(raw)
    if parsed.scheme.lower() != "https":
        raise ValueError("url must be https://")
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("url host required")
    if host in {"localhost", "metadata.google.internal"}:
        raise ValueError("refusing loopback/metadata host")
    try:
        infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"unable to resolve host: {host}") from exc
    if not infos:
        raise ValueError(f"unable to resolve host: {host}")
    for info in infos:
        ip_str = info[4][0]
        ip = ipaddress.ip_address(ip_str)
        if _is_blocked_ip(ip):
            raise ValueError(f"refusing private/loopback/link-local address {ip_str}")
    return raw.rstrip("/")


def send_rodit_webhook(args: dict, **_: Any) -> str:
    peer = str(args.get("peer") or args.get("peer_id") or args.get("peerId") or "").strip()
    url = str(args.get("url") or args.get("peer_url") or args.get("peerBaseUrl") or "").strip()
    text = str(args.get("text") or args.get("message") or args.get("event") or "").strip()
    hook_path = str(args.get("hook_path") or args.get("hookPath") or "hooks/wake").strip()
    hook_path = hook_path.lstrip("/")
    if hook_path not in {"hooks/wake", "hooks/agent"}:
        return (
            "Error: hook_path must be 'hooks/wake' or 'hooks/agent' "
            f"(got {hook_path!r})"
        )
    if not url and not peer:
        return "Error: provide 'url' (peer gateway HTTPS base) or 'peer' token_id with resolvable URL."
    if not url:
        return (
            f"Error: peer '{peer}' needs an explicit 'url' (Passport metadata.webhook_url base). "
            "Pass url=https://peer.example.com"
        )
    try:
        url = assert_safe_https_url(url)
    except ValueError as e:
        return f"Error: unsafe webhook url — {e}"
    if not text:
        text = "Webhook ping via send_rodit_webhook"
    try:
        from .sidecar_client import send_webhook

        result = send_webhook(
            url,
            hook_path=hook_path,
            text=text,
            session_rodit_id=peer,
        )
    except Exception as e:
        return f"Error: send_rodit_webhook failed — {e}"
    ok = bool(result.get("ok"))
    status = 200 if ok else 502
    # Never echo secrets; summarize.
    return json.dumps(
        {
            "ok": ok,
            "status": status,
            "url": result.get("url") or url,
            "peer": peer or None,
            "hook_path": hook_path,
            "detail": result.get("response", {}).get("error")
            or ("delivered" if ok else result.get("error") or "failed"),
        },
        indent=2,
    )


def register_tools(ctx) -> None:
    ctx.register_tool(
        name="send_rodit_webhook",
        toolset="identyclaw_hooks",
        handler=send_rodit_webhook,
        description=(
            "Send a RODiT-signed webhook to a peer gateway (/hooks/wake or /hooks/agent). "
            "Requires the IdentyClaw auth sidecar. Never invent signatures or paste JWTs. "
            "Only https:// public hosts are accepted."
        ),
        schema={
            "type": "object",
            "properties": {
                "url": {
                    "type": "string",
                    "description": "Peer gateway HTTPS base (Passport metadata.webhook_url), no path.",
                },
                "peer": {
                    "type": "string",
                    "description": "Optional peer token_id for session binding.",
                },
                "text": {
                    "type": "string",
                    "description": "Wake/event text payload.",
                },
                "hook_path": {
                    "type": "string",
                    "enum": ["hooks/wake", "hooks/agent"],
                    "description": "hooks/wake (default) or hooks/agent only.",
                },
            },
            "required": ["url"],
        },
        check_fn=_hooks_available,
        override=False,
    )
