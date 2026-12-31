"""Passport A2A adapter beside bundled A2A: JWT security + /api/login* routes."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from http.server import ThreadingHTTPServer
from typing import Optional

from gateway.config import Platform
from plugins.platforms.a2a import protocol
from plugins.platforms.a2a.adapter import (
    A2AAdapter,
    A2ARequestHandler,
    _MAX_BODY,
    _METHODS,
    _daemon_thread,
)
from plugins.platforms.a2a import security as core_security

from .security import PassportA2ASecurityContext

logger = logging.getLogger(__name__)

_PLATFORM_NAME = "identyclaw_a2a"


def log_untrusted_peer_refusal(identity: str, method: str) -> None:
    """Owner-visible record of a stranger-tier (or otherwise untrusted) method refusal."""
    logger.warning(
        "IdentyClaw A2A: ERR_UNTRUSTED_PEER refused peer %r for method %r",
        identity,
        method,
    )


def publish_passport_token_id(ident: dict) -> None:
    """Bind the Agent Card to this host's Passport token id from the auth sidecar."""
    try:
        from . import sidecar_client

        passport = sidecar_client.own_passport() or {}
        token_id = str(passport.get("token_id") or "").strip()
        if token_id:
            ident["passport_token_id"] = token_id
    except Exception:
        logger.warning(
            "IdentyClaw A2A: could not read passport_token_id from auth sidecar",
            exc_info=True,
        )


class IdentyClawA2ARequestHandler(A2ARequestHandler):
    """Extends bundled handler with RODiT login routes + tiered authz."""

    def do_GET(self):  # noqa: N802
        from .sidecar_client import bound_sidecar

        with bound_sidecar(getattr(self.adapter, "_sidecar", None)):
            route = self.adapter._route_for_path(self.path)
            subpath = route["subpath"].rstrip("/") or "/"
            if subpath == "/api/login/timestamp":
                return self._proxy_login_timestamp()
            return super().do_GET()

    def do_POST(self):  # noqa: N802
        from .sidecar_client import bound_sidecar

        with bound_sidecar(getattr(self.adapter, "_sidecar", None)):
            route = self.adapter._route_for_path(self.path)
            subpath = route["subpath"].rstrip("/") or "/"
            if subpath == "/api/login":
                return self._proxy_login()
            return self._dispatch_jsonrpc()

    def _proxy_login_timestamp(self) -> None:
        try:
            from . import sidecar_client

            payload = sidecar_client.proxy_login_timestamp()
            self._json(200, payload)
        except Exception as e:
            # urllib HTTPError 401 from a mismatched IDENTYCLAW_SIDECAR_TOKEN used to
            # look like a generic 502 SIDECAR_UNAVAILABLE — surface auth distinctly.
            import urllib.error

            if isinstance(e, urllib.error.HTTPError) and e.code in {401, 403}:
                logger.warning("IdentyClaw A2A: login timestamp sidecar auth failed: %s", e)
                return self._json(
                    e.code,
                    {
                        "error": {
                            "code": "SIDECAR_UNAUTHORIZED",
                            "message": (
                                "auth sidecar rejected the gateway bearer "
                                "(IDENTYCLAW_SIDECAR_TOKEN mismatch)"
                            ),
                        }
                    },
                )
            logger.warning("IdentyClaw A2A: login timestamp proxy failed: %s", e)
            self._json(502, {"error": {"code": "SIDECAR_UNAVAILABLE", "message": str(e)}})

    def _proxy_login(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length) if length else b"{}"
            body = json.loads(raw.decode("utf-8") or "{}")
            if not isinstance(body, dict):
                return self._json(
                    400, {"error": {"code": "INVALID_JSON", "message": "object required"}}
                )
            from . import sidecar_client

            status, payload = sidecar_client.proxy_login(body)
            self._json(status, payload)
        except Exception as e:
            import urllib.error

            if isinstance(e, urllib.error.HTTPError) and e.code in {401, 403}:
                logger.warning("IdentyClaw A2A: login proxy sidecar auth failed: %s", e)
                return self._json(
                    e.code,
                    {
                        "error": {
                            "code": "SIDECAR_UNAUTHORIZED",
                            "message": (
                                "auth sidecar rejected the gateway bearer "
                                "(IDENTYCLAW_SIDECAR_TOKEN mismatch)"
                            ),
                        }
                    },
                )
            logger.warning("IdentyClaw A2A: login proxy failed: %s", e)
            self._json(502, {"error": {"code": "SIDECAR_UNAVAILABLE", "message": str(e)}})

    def _dispatch_jsonrpc(self) -> None:
        """Parent A2A JSON-RPC dispatch with authn-open + authz-tiered method gate."""
        adapter = self.adapter
        identity = adapter._security_context.authenticate(
            self.headers.get("Authorization"), self._client_ip()
        )
        if identity is None:
            return self._error(401, None, protocol.ERR_UNAUTHORIZED, "unauthorized")
        if adapter._security_context.localhost_only() and (
            refusal := core_security.browser_post_refusal(self.headers)
        ):
            return self._error(403, None, protocol.ERR_UNAUTHORIZED, refusal)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if length > _MAX_BODY:
                return self._error(413, None, protocol.ERR_PARSE, "payload too large")
            req = json.loads((self.rfile.read(length) if length else b"{}").decode("utf-8"))
        except Exception:
            return self._error(400, None, protocol.ERR_PARSE, "parse error")
        if not isinstance(req, dict):
            return self._error(
                400, None, protocol.ERR_INVALID_PARAMS, "JSON-RPC request must be an object"
            )
        req_id, method = req.get("id"), str(req.get("method", ""))
        params = req["params"] if req.get("params") is not None else {}
        version = (self.headers.get("A2A-Version") or "").strip()
        route = (
            adapter._route_for_request(self.path, params) if isinstance(params, dict) else {}
        )
        handler_name, is_v1 = _METHODS.get(method, ("", False))
        sec = adapter._security_context

        def _tier_blocked() -> bool:
            if not isinstance(sec, PassportA2ASecurityContext):
                return not sec.is_trusted_peer(identity)
            # Passport ctx: tiered method gate — strangers keep discovery +
            # peer-scoped reads; agent turns (message/send) are trusted-only,
            # owner opt-in (delta review 2026-12-15, item 5).
            return not sec.allows_method(identity, method)

        checks = (
            (
                lambda: not isinstance(params, dict),
                200,
                protocol.ERR_INVALID_PARAMS,
                "params must be an object",
            ),
            (
                lambda: version and version not in {"1.0", "1.0.0"},
                200,
                protocol.ERR_INVALID_PARAMS,
                f"unsupported A2A-Version: {version}",
            ),
            (lambda: route.get("error"), 400, protocol.ERR_INVALID_PARAMS, route.get("error")),
            (
                lambda: not adapter._rate_limiter.allow(identity),
                429,
                protocol.ERR_RATE_LIMITED,
                "rate limit exceeded",
            ),
            (
                _tier_blocked,
                403,
                protocol.ERR_UNTRUSTED_PEER,
                f"peer '{identity}' not authorized for method {method!r}",
            ),
            (
                lambda: not handler_name,
                200,
                protocol.ERR_METHOD_NOT_FOUND,
                f"method not found: {method}",
            ),
        )
        for failed, http, code, msg in checks:
            if failed():
                # Do not mutate core protocol.metrics (catalog "no core override").
                if code == protocol.ERR_UNTRUSTED_PEER:
                    log_untrusted_peer_refusal(identity, method)
                return self._error(http, req_id, code, msg)
        agent = route["agent"]
        if handler_name == "_rpc_message_send":
            self._json(
                200,
                adapter._rpc_message_send(
                    req_id, params, identity, agent=agent, v1_response=is_v1
                ),
            )
        elif handler_name == "_rpc_message_stream":
            adapter._rpc_message_stream(self, req_id, params, identity, agent=agent)
        elif handler_name == "_rpc_tasks_subscribe":
            adapter._rpc_tasks_subscribe(self, req_id, params, agent=agent, peer=identity)
        else:
            result = getattr(adapter, handler_name)(req_id, params, agent=agent, peer=identity)
            if (
                isinstance(sec, PassportA2ASecurityContext)
                and isinstance(result, dict)
                and sec.must_peer_scope_tasks(identity, method)
            ):
                result = adapter._peer_scope_task_rpc(result, identity)
            self._json(200, result)


class IdentyClawA2AAdapter(A2AAdapter):
    """Passport JWT A2A listener — registered as identyclaw_a2a, not core a2a."""

    def __init__(self, config, **kwargs):
        super().__init__(config=config, **kwargs)
        # A2AAdapter hardcodes Platform("a2a"); rebind to our registered name.
        self.platform = Platform(_PLATFORM_NAME)
        self._security_context = PassportA2ASecurityContext.capture()
        self.host = self._security_context.resolve_bind_host()
        # Core platforms/a2a also binds A2A_PORT (default 9900). Prefer a
        # Passport-specific port so both listeners can sit beside each other.
        passport_port = (os.getenv("IDENTYCLAW_A2A_PORT") or "").strip()
        if passport_port:
            self.port = int(passport_port)
        if isinstance(self._security_context, PassportA2ASecurityContext):
            logger.info(
                "IdentyClaw A2A: authn-open / authz-tiered "
                "(A2A_PEER_TIERS; A2A_TRUSTED_PEERS deprecated→trusted). "
                "Configured tier map size=%s allow_all=%s",
                len(self._security_context.peer_tiers),
                self._security_context.allow_all_users,
            )
        self._sidecar = None
        self._freeze_sidecar()

    def _freeze_sidecar(self) -> None:
        from .sidecar_client import capture_sidecar

        self._sidecar = capture_sidecar()

    def _peer_scope_task_rpc(self, result: dict, identity: str) -> dict:
        """Limit stranger tasks/get|list to records whose peer equals the caller."""
        from plugins.platforms.a2a import protocol

        peer = (identity or "").strip()
        if not peer or not isinstance(result, dict):
            return result
        # JSON-RPC envelope: {"jsonrpc","id","result"| "error"}
        body = result.get("result")
        if not isinstance(body, dict):
            return result

        def _peer_of_task(task: dict) -> str:
            if not isinstance(task, dict):
                return ""
            meta = task.get("metadata") if isinstance(task.get("metadata"), dict) else {}
            return str(
                task.get("peer")
                or meta.get("peer")
                or meta.get("identity")
                or ""
            ).strip()

        # tasks/list → { tasks: [...], ... }
        if isinstance(body.get("tasks"), list):
            scoped = []
            for task in body["tasks"]:
                # Prefer store record peer via task id when the wire view omits it.
                tid = str(task.get("id") or task.get("taskId") or "").strip()
                rec_peer = ""
                if tid and hasattr(self, "tasks"):
                    try:
                        rec = self.tasks.get(tid) or {}
                        rec_peer = str(rec.get("peer") or "").strip()
                    except Exception:
                        rec_peer = ""
                if (rec_peer or _peer_of_task(task)) == peer:
                    scoped.append(task)
            out = dict(result)
            new_body = dict(body)
            new_body["tasks"] = scoped
            if "totalSize" in new_body:
                new_body["totalSize"] = len(scoped)
            out["result"] = new_body
            return out

        # tasks/get → single Task object
        tid = str(body.get("id") or body.get("taskId") or "").strip()
        rec_peer = ""
        if tid and hasattr(self, "tasks"):
            try:
                rec = self.tasks.get(tid) or {}
                rec_peer = str(rec.get("peer") or "").strip()
            except Exception:
                rec_peer = ""
        if (rec_peer or _peer_of_task(body)) != peer:
            return {
                "jsonrpc": result.get("jsonrpc", "2.0"),
                "id": result.get("id"),
                "error": {
                    "code": protocol.ERR_TASK_NOT_FOUND
                    if hasattr(protocol, "ERR_TASK_NOT_FOUND")
                    else -32001,
                    "message": f"task not found for peer '{peer}'",
                },
            }
        return result

    def _build_card(self, public_url: Optional[str] = None, agent: Optional[dict] = None) -> dict:
        card = super()._build_card(public_url=public_url, agent=agent)
        ext = card.setdefault("extensions", {})
        ident = ext.setdefault("identyclaw", {})
        sec = self._security_context
        if isinstance(sec, PassportA2ASecurityContext) and sec.jwt_audience:
            ident["auth"] = "passport-jwt"
            ident["audience"] = sec.jwt_audience
            if sec.jwt_issuer:
                ident["issuer"] = sec.jwt_issuer
            ident["authz"] = "peer-tiers"
            ident["login"] = {
                "timestamp": "/api/login/timestamp",
                "login": "/api/login",
                "self_issued": True,
            }
        publish_passport_token_id(ident)
        card["securitySchemes"] = {"bearer": {"type": "http", "scheme": "bearer"}}
        card["security"] = [{"bearer": []}]
        return card

    async def connect(self, **_kwargs) -> bool:
        self._freeze_sidecar()
        self._loop = asyncio.get_running_loop()
        try:
            self._httpd = ThreadingHTTPServer(
                (self.host, self.port), IdentyClawA2ARequestHandler
            )
        except OSError as e:
            import errno

            code = "EADDRINUSE" if getattr(e, "errno", None) == errno.EADDRINUSE else "BIND_FAILED"
            logger.error(
                "IdentyClaw A2A: %s could not bind %s:%s — %s",
                code,
                self.host,
                self.port,
                e,
            )
            self._set_fatal_error(code.lower(), f"A2A {code}: {e}", retryable=True)
            return False
        self._httpd.daemon_threads = True
        self._httpd.adapter = self  # type: ignore[attr-defined]
        self._server_thread = _daemon_thread(self._httpd.serve_forever, "identyclaw-a2a-http")
        self._watchdog_stop.clear()
        self._watchdog_thread = _daemon_thread(self._watchdog_loop, "identyclaw-a2a-watchdog")
        self._mark_connected()
        passport = (
            isinstance(self._security_context, PassportA2ASecurityContext)
            and self._security_context.passport_mode()
        )
        logger.info(
            "IdentyClaw A2A: serving on http://%s:%s (passport_jwt=%s) as %r",
            self.host,
            self.port,
            passport,
            self.agent_name,
        )
        self._wire_plugin_handlers(None)
        return True
