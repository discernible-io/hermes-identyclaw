"""identyclaw-auth selftest — which leg of HOLA / verify / webhook actually died.

A dead webhook gateway is reported as WEBHOOK_GATEWAY_DOWN and does not
fail the auth sidecar or imply A2A is broken (that mislabel was
SIDECAR_UNAVAILABLE).
"""

from __future__ import annotations

import json
import os
import socket
import urllib.error
import urllib.request
from typing import Any, Callable, Optional


def _tcp_open(host: str, port: int, timeout: float = 1.5) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _http_json(url: str, timeout: float = 2.0) -> tuple[int, dict]:
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 — localhost probe
            payload = json.loads(resp.read().decode("utf-8"))
            if not isinstance(payload, dict):
                payload = {"ok": False, "error": "non-object body"}
            return resp.status, payload
    except urllib.error.HTTPError as exc:
        try:
            payload = json.loads(exc.read().decode("utf-8"))
        except Exception:
            payload = {"ok": False, "error": str(exc)}
        if not isinstance(payload, dict):
            payload = {"ok": False, "error": str(exc)}
        return exc.code, payload
    except Exception as exc:
        return 0, {"ok": False, "error": str(exc)}


def probe_sidecar_leg(status: dict[str, Any]) -> dict[str, Any]:
    """Health is socket liveness. A pidfile alone is never healthy."""
    healthy = bool(status.get("healthy"))
    leg: dict[str, Any] = {
        "name": "sidecar",
        "ok": healthy,
        "liveness": "socket",
        "base": status.get("base"),
        "pid": status.get("pid"),
        "pid_alive": status.get("pid_alive"),
        "stale_pidfile": bool(status.get("stale_pidfile")),
    }
    if not healthy:
        leg["code"] = "SIDECAR_DOWN"
        leg["error"] = (
            "auth sidecar socket is not answering /health "
            "(a pidfile is not liveness)"
        )
    return leg


def probe_version_leg(status: dict[str, Any], *, expected_api: str = "v1") -> dict[str, Any]:
    if not status.get("healthy"):
        return {
            "name": "sidecar_api",
            "ok": False,
            "skipped": True,
            "code": "SIDECAR_DOWN",
            "error": "skipped because the auth sidecar socket is down",
        }
    api = str(status.get("api") or "")
    login_server = str(status.get("login_server") or "")
    ok = api == expected_api and login_server == "/v1/login_server"
    leg: dict[str, Any] = {
        "name": "sidecar_api",
        "ok": ok,
        "api": api or None,
        "expected_api": expected_api,
        "login_server": login_server or None,
    }
    if not ok:
        leg["code"] = "SIDECAR_VERSION_MISMATCH"
        leg["error"] = (
            f"plugin expects API {expected_api} POST /v1/login_server; "
            f"sidecar reported api={api or 'missing'} login_server={login_server or 'missing'}"
        )
    return leg


def probe_webhook_gateway(
    *,
    host: Optional[str] = None,
    port: Optional[int] = None,
    tcp_open: Optional[Callable[[str, int], bool]] = None,
    http_json: Optional[Callable[[str], tuple[int, dict]]] = None,
) -> dict[str, Any]:
    """Webhook receive side. Failure here must not be labeled as the auth sidecar."""
    host = (host or os.getenv("IDENTYCLAW_HOOKS_HOST") or "127.0.0.1").strip() or "127.0.0.1"
    if port is None:
        raw = (os.getenv("IDENTYCLAW_HOOKS_PORT") or "9911").strip() or "9911"
        try:
            port = int(raw)
        except ValueError:
            port = 9911
    check = tcp_open or _tcp_open
    fetch = http_json or (lambda url: _http_json(url))
    if not check(host, port):
        return {
            "name": "webhook_gateway",
            "ok": False,
            "code": "WEBHOOK_GATEWAY_DOWN",
            "affects_a2a": False,
            "host": host,
            "port": port,
            "error": (
                f"nothing is accepting connections on {host}:{port}. "
                "Signed /hooks/* delivery will fail. A2A and the auth sidecar "
                "are separate — do not treat this as SIDECAR_UNAVAILABLE."
            ),
        }
    status, body = fetch(f"http://{host}:{port}/health")
    service = str(body.get("service") or "")
    ok = status == 200 and body.get("ok") is True and service in {"", "identyclaw-webhooks"}
    leg: dict[str, Any] = {
        "name": "webhook_gateway",
        "ok": ok,
        "affects_a2a": False,
        "host": host,
        "port": port,
        "http_status": status,
        "service": service or None,
    }
    if not ok:
        leg["code"] = "WEBHOOK_GATEWAY_DOWN"
        leg["error"] = body.get("error") or f"webhook /health on {host}:{port} was not identyclaw-webhooks"
    return leg


def _leg_from_hola(name: str, result: Any) -> dict[str, Any]:
    if not isinstance(result, dict):
        return {"name": name, "ok": False, "code": "HOLA_FAIL", "error": "non-object result"}
    if result.get("skipped"):
        return {
            "name": name,
            "ok": True,
            "skipped": True,
            "code": result.get("code") or "SKIPPED",
            "error": result.get("error"),
        }
    ok = bool(result.get("ok", result.get("verified")))
    leg: dict[str, Any] = {"name": name, "ok": ok}
    if result.get("hola") and name == "hola_mint":
        # Do not echo the line (it is a credential-bearing handshake).
        leg["minted"] = True
    if not ok:
        leg["code"] = result.get("code") or ("HOLA_MINT_FAIL" if name == "hola_mint" else "HOLA_VERIFY_FAIL")
        leg["error"] = result.get("error") or result.get("stderr") or "leg failed"
    return leg


def run_selftest(
    *,
    sidecar_status: Optional[Callable[[], dict]] = None,
    mint_hola: Optional[Callable[[], Any]] = None,
    verify_hola: Optional[Callable[[str], Any]] = None,
    probe_webhook: Optional[Callable[[], dict]] = None,
    expected_api: str = "v1",
) -> dict[str, Any]:
    """HOLA mint → API verify, plus an independent webhook-gateway probe."""
    status_fn = sidecar_status or _default_sidecar_status
    mint_fn = mint_hola or _default_mint_hola
    verify_fn = verify_hola or _default_verify_hola
    webhook_fn = probe_webhook or probe_webhook_gateway

    status = status_fn() or {}
    sidecar = probe_sidecar_leg(status)
    version = probe_version_leg(status, expected_api=expected_api)
    legs: list[dict[str, Any]] = [sidecar, version]

    hola_line = ""
    if not sidecar["ok"] or not version["ok"]:
        legs.append(
            {
                "name": "hola_mint",
                "ok": False,
                "skipped": True,
                "code": sidecar.get("code") or version.get("code") or "SIDECAR_DOWN",
                "error": "skipped until the auth sidecar socket and API pin match",
            }
        )
        legs.append(
            {
                "name": "hola_verify",
                "ok": False,
                "skipped": True,
                "code": "HOLA_MINT_FAIL",
                "error": "skipped because HOLA was not minted",
            }
        )
    else:
        try:
            minted = mint_fn()
        except Exception as exc:
            minted = {"ok": False, "code": "HOLA_MINT_FAIL", "error": str(exc)}
        legs.append(_leg_from_hola("hola_mint", minted))
        if isinstance(minted, dict) and minted.get("hola") and not minted.get("skipped"):
            hola_line = str(minted["hola"])
        if hola_line:
            try:
                verified = verify_fn(hola_line)
            except Exception as exc:
                verified = {"ok": False, "code": "HOLA_VERIFY_FAIL", "error": str(exc)}
            legs.append(_leg_from_hola("hola_verify", verified))
        else:
            mint_leg = legs[-1]
            legs.append(
                {
                    "name": "hola_verify",
                    "ok": False,
                    "skipped": bool(mint_leg.get("skipped")),
                    "code": "HOLA_MINT_FAIL" if not mint_leg.get("skipped") else mint_leg.get("code"),
                    "error": "skipped because HOLA mint did not return a line",
                }
            )

    try:
        webhook = webhook_fn()
    except Exception as exc:
        webhook = {
            "name": "webhook_gateway",
            "ok": False,
            "code": "WEBHOOK_GATEWAY_DOWN",
            "affects_a2a": False,
            "error": str(exc),
        }

    auth_legs = [leg for leg in legs if leg["name"] != "webhook_gateway"]
    auth_ok = all(leg.get("ok") for leg in auth_legs)
    return {
        "ok": auth_ok,
        "command": "identyclaw-auth selftest",
        "auth_ok": auth_ok,
        "webhook_ok": bool(webhook.get("ok")),
        "legs": legs,
        "webhook_gateway": webhook,
        "note": (
            "auth_ok covers the sidecar socket, the v1 API pin, and HOLA mint→verify. "
            "webhook_gateway is independent: WEBHOOK_GATEWAY_DOWN does not mean the "
            "auth sidecar or A2A mint path is down."
        ),
    }


def _default_sidecar_status() -> dict[str, Any]:
    from . import node_bridge

    return node_bridge.sidecar_status()


def _default_mint_hola() -> dict[str, Any]:
    from . import node_bridge

    if not node_bridge.resolve_active_near_credentials() and not (
        os.getenv("NEAR_CREDENTIALS_FILE_PATH") or ""
    ).strip():
        return {
            "ok": False,
            "skipped": True,
            "code": "NO_CREDENTIALS",
            "error": "no NEAR credentials — HOLA mint/verify skipped",
        }
    return node_bridge.run_idcp(["create_hola", "--recipient", "MUNDO"])


def _default_verify_hola(hola: str) -> dict[str, Any]:
    from . import node_bridge

    result = node_bridge.run_idcp(["verify_hola", "--hola", hola, "--expected", "MUNDO"])
    if isinstance(result, dict) and "ok" not in result and "verified" in result:
        result = {**result, "ok": bool(result.get("verified"))}
    return result
