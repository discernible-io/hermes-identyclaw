"""Thin HTTP client for the worker presence control plane.

No ANAM_* / LIVEKIT_* / RECALL_* secrets — those stay on the worker host.
Channels: livekit (Anam agent-face) and recall (Zoom / Teams / Google Meet).
Real wiring lands with livekitworker-idc TODO item 14 + PRESENCE-CONTROL-PLANE.md.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any, Optional

# Contract stub returned when IDENTYCLAW_PRESENCE_CONTROL_URL is unset.
PRESENCE_CONTRACT: dict[str, Any] = {
    "tracks": ["agent-face", "agent-qr", "agent-audio"],
    "topic": "identyclaw.welcome",
    "ops": ["start", "stop", "speak", "status"],
    "channels": ["livekit", "recall"],
    "proofSource": ["demo-oracle", "agent-hola"],
}

def _get_secret(name: str) -> str:
    """Credentials/config from the active Hermes profile secret_scope only.

    A miss means 'not configured' — no ambient process-env fallback
    (delta review 2026-12-15, item 3). Operators: set presence config in the
    profile secret scope or pass CLI overrides.
    """
    try:
        from agent.secret_scope import get_secret

        val = get_secret(name)
    except Exception:
        val = None
    if val is not None and str(val).strip():
        return str(val).strip()
    return ""


_UNCONFIGURED_ERROR = (
    "Presence control plane not configured (IDENTYCLAW_PRESENCE_CONTROL_URL). "
    "Install identyclaw-presence for LiveKit/Anam agent-face and/or Recall.ai "
    "meeting join (Zoom/Teams/Google Meet); do not put ANAM_API_KEY / LiveKit / "
    "RECALL_* secrets in Hermes. Set IDENTYCLAW_PRESENCE_CONTROL_URL / "
    "IDENTYCLAW_PRESENCE_CONTROL_TOKEN in the profile secret scope or via CLI "
    "override."
)

_DEFAULT_TIMEOUT = 15.0


def resolve_control_url(override: Optional[str] = None) -> str:
    """Return stripped base URL from override or profile secret (no trailing slash)."""
    raw = (override or _get_secret("IDENTYCLAW_PRESENCE_CONTROL_URL") or "").strip()
    return raw.rstrip("/")


def not_configured(control_url_override: Optional[str] = None) -> dict[str, Any]:
    """Contract stub when the worker control plane URL is unset."""
    return {
        "ok": False,
        "error": _UNCONFIGURED_ERROR,
        "contract": dict(PRESENCE_CONTRACT),
        "controlUrl": resolve_control_url(control_url_override) or None,
    }


def _auth_headers() -> dict[str, str]:
    """Optional shared gate with worker PRESENCE_CONTROL_TOKEN (not RECALL/Anam)."""
    token = _get_secret("IDENTYCLAW_PRESENCE_CONTROL_TOKEN")
    if not token:
        return {}
    return {"Authorization": f"Bearer {token}"}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse redirects so the presence bearer cannot be forwarded off-box."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        raise urllib.error.HTTPError(
            newurl,
            code,
            f"presence control redirect refused ({code} → {newurl})",
            headers,
            fp,
        )


def _opener() -> urllib.request.OpenerDirector:
    return urllib.request.build_opener(_NoRedirect)


def _http_json(
    method: str,
    url: str,
    *,
    body: Optional[dict[str, Any]] = None,
    timeout: float = _DEFAULT_TIMEOUT,
) -> dict[str, Any]:
    data = None
    headers = {"Accept": "application/json", **_auth_headers()}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
    try:
        with _opener().open(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            status = getattr(resp, "status", None) or resp.getcode()
            try:
                payload: Any = json.loads(raw) if raw.strip() else {}
            except json.JSONDecodeError:
                payload = {"raw": raw}
            if not isinstance(payload, dict):
                payload = {"result": payload}
            return {
                "ok": 200 <= int(status) < 300,
                "status": int(status),
                "controlUrl": url.rsplit("/", 1)[0] if "/" in url else url,
                "method": method.upper(),
                "path": "/" + url.rstrip("/").rsplit("/", 1)[-1],
                "response": payload,
            }
    except urllib.error.HTTPError as exc:
        raw = ""
        try:
            raw = exc.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        try:
            payload = json.loads(raw) if raw.strip() else {"error": str(exc.reason)}
        except json.JSONDecodeError:
            payload = {"error": raw or str(exc.reason)}
        return {
            "ok": False,
            "status": int(exc.code),
            "controlUrl": url.rsplit("/", 1)[0] if "/" in url else url,
            "method": method.upper(),
            "path": "/" + url.rstrip("/").rsplit("/", 1)[-1],
            "error": f"HTTP {exc.code}",
            "response": payload if isinstance(payload, dict) else {"result": payload},
        }
    except urllib.error.URLError as exc:
        return {
            "ok": False,
            "controlUrl": url.rsplit("/", 1)[0] if "/" in url else url,
            "method": method.upper(),
            "path": "/" + url.rstrip("/").rsplit("/", 1)[-1],
            "error": f"control plane unreachable: {exc.reason}",
        }
    except TimeoutError:
        return {
            "ok": False,
            "controlUrl": url.rsplit("/", 1)[0] if "/" in url else url,
            "method": method.upper(),
            "path": "/" + url.rstrip("/").rsplit("/", 1)[-1],
            "error": "control plane timed out",
        }


def call_op(
    op: str,
    *,
    control_url: Optional[str] = None,
    body: Optional[dict[str, Any]] = None,
    timeout: float = _DEFAULT_TIMEOUT,
) -> dict[str, Any]:
    """Call worker control-plane op: start|stop|speak|status.

    Shape (when URL set):
      status → GET  {base}/status
      start  → POST {base}/start  (+ optional JSON body)
      stop   → POST {base}/stop
      speak  → POST {base}/speak  (+ text / script fields)

    start body may include:
      channel=livekit|recall (default livekit when unset)
      meetingUrl / botName when channel=recall
      proofSource / tokenId / room for livekit

    When URL unset → not_configured() contract stub.
    """
    op_norm = (op or "").strip().lower()
    if op_norm not in PRESENCE_CONTRACT["ops"]:
        return {"ok": False, "error": f"unknown presence op: {op!r}", "contract": dict(PRESENCE_CONTRACT)}

    base = resolve_control_url(control_url)
    if not base:
        return not_configured(control_url)

    url = f"{base}/{op_norm}"
    if op_norm == "status":
        return _http_json("GET", url, timeout=timeout)
    return _http_json("POST", url, body=body or {}, timeout=timeout)
