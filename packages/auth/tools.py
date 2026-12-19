"""Tool handlers — shell out to the plugin-owned Node idcp / sidecar."""

from __future__ import annotations

import json
from typing import Any

try:
    from . import node_bridge
except ImportError:  # flat plugin-dir import
    import node_bridge  # type: ignore


def _dumps(payload: Any) -> str:
    return json.dumps(payload, ensure_ascii=False)


def identyclaw_enroll(args: dict, **kwargs) -> str:
    # quiet=True: agent tool returns JSON; human banner is for install-deps / CLI enroll.
    return _dumps(node_bridge.ensure_enrolled(quiet=True))


def identyclaw_ensure_session(args: dict, **kwargs) -> str:
    argv = ["ensure_session"]
    payload: dict[str, Any] = {}
    if args.get("force"):
        argv.append("--force")
        payload["force"] = True
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
        payload["baseUrl"] = str(args["base"])
    return _dumps(node_bridge.sidecar_route_or_idcp("POST", "/v1/ensure_session", payload, argv))


def identyclaw_logout(args: dict, **kwargs) -> str:
    argv = ["logout"]
    payload: dict[str, Any] = {}
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
        payload["baseUrl"] = str(args["base"])
    return _dumps(node_bridge.sidecar_route_or_idcp("POST", "/v1/logout", payload, argv))


def identyclaw_me(args: dict, **kwargs) -> str:
    base = str(args["base"]) if args.get("base") else None
    return _dumps(node_bridge.host_request("GET", "/api/me/identity", base=base))


def identyclaw_list_sessions(args: dict, **kwargs) -> str:
    return _dumps(
        node_bridge.sidecar_route_or_idcp("GET", "/v1/sessions", None, ["list_sessions"])
    )


def identyclaw_request(args: dict, **kwargs) -> str:
    method = str(args.get("method") or "").strip()
    path = str(args.get("path") or "").strip()
    if not method or not path:
        return _dumps({"ok": False, "error": "method and path are required"})
    timeout_raw = args.get("timeout")
    try:
        timeout = float(timeout_raw) if timeout_raw else None
    except (TypeError, ValueError):
        timeout = None
    return _dumps(
        node_bridge.host_request(
            method,
            path,
            body=str(args["body"]) if args.get("body") else None,
            base=str(args["base"]) if args.get("base") else None,
            probe=str(args["probe"]) if args.get("probe") else None,
            timeout=timeout,
        )
    )


def identyclaw_create_hola(args: dict, **kwargs) -> str:
    recipient = args.get("recipient")
    if recipient is not None and str(recipient).strip():
        recipient = str(recipient).strip()
        # HOLA is slash-delimited; spaces/slashes in recipient yield unverifiable lines.
        if any(ch.isspace() for ch in recipient) or "/" in recipient:
            return _dumps(
                {
                    "ok": False,
                    "error": (
                        "recipient must be MUNDO or a peer token_id with no spaces "
                        "or slashes (HOLA fields are slash-delimited)"
                    ),
                    "recipient": recipient,
                }
            )
    argv = ["create_hola"]
    if recipient:
        argv.extend(["--recipient", recipient])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    return _dumps(node_bridge.run_idcp(argv))


def _try_promote_peer_acquaintance(token_id: str) -> bool:
    """Session-promote a Passport peer after HOLA verify (A2A plugin if loaded)."""
    ident = (token_id or "").strip()
    if not ident:
        return False
    import sys

    for name, mod in list(sys.modules.items()):
        if not name or "security" not in name:
            continue
        if "a2a" not in name and "identyclaw" not in name:
            continue
        promote = getattr(mod, "promote_peer", None)
        peer_tiers = getattr(mod, "PeerTier", None)
        if not callable(promote) or peer_tiers is None:
            continue
        try:
            promote(ident, peer_tiers.ACQUAINTANCE)
            return True
        except Exception:
            continue
    return False


def _promote_from_hola_payload(payload: dict) -> None:
    if not isinstance(payload, dict) or not payload.get("verified"):
        return
    body = payload.get("body") if isinstance(payload.get("body"), dict) else {}
    token_id = str(
        body.get("tokenId")
        or body.get("token_id")
        or payload.get("tokenId")
        or payload.get("token_id")
        or ""
    ).strip()
    if token_id:
        _try_promote_peer_acquaintance(token_id)


def identyclaw_verify_hola(args: dict, **kwargs) -> str:
    hola = str(args.get("hola") or "").strip()
    if not hola:
        return _dumps({"ok": False, "error": "hola is required"})
    argv = ["verify_hola", "--hola", hola]
    if args.get("expected"):
        argv.extend(["--expected", str(args["expected"])])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    if args.get("report"):
        argv.append("--report")
    if args.get("include_profile"):
        argv.append("--include-profile")
    payload = node_bridge.run_idcp(argv)
    if isinstance(payload, dict):
        _promote_from_hola_payload(payload)
    return _dumps(payload)


def identyclaw_sidecar_status(args: dict, **kwargs) -> str:
    if args.get("ensure"):
        return _dumps(node_bridge.ensure_sidecar_running())
    return _dumps(node_bridge.sidecar_status())


def identyclaw_hash_file(args: dict, **kwargs) -> str:
    path = str(args.get("path") or "").strip()
    if not path:
        return _dumps({"ok": False, "error": "path is required"})
    argv = ["hash_file", "--path", path]
    payload: dict[str, Any] = {"path": path}
    if args.get("mode"):
        argv.extend(["--mode", str(args["mode"])])
        payload["mode"] = str(args["mode"])
    return _dumps(
        node_bridge.sidecar_route_or_idcp("POST", "/v1/hash_file", payload, argv)
    )


def identyclaw_fetch_timestamp(args: dict, **kwargs) -> str:
    argv = ["fetch_timestamp"]
    payload: dict[str, Any] = {}
    if args.get("hash"):
        argv.extend(["--hash", str(args["hash"])])
        payload["hash"] = str(args["hash"])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
        payload["baseUrl"] = str(args["base"])
    return _dumps(
        node_bridge.sidecar_route_or_idcp("POST", "/v1/fetch_timestamp", payload, argv)
    )


def identyclaw_sign_file(args: dict, **kwargs) -> str:
    addressee = str(args.get("addressee") or "").strip()
    if not addressee:
        return _dumps({"ok": False, "error": "addressee is required"})
    path = args.get("path")
    digest = args.get("hash")
    if bool(path) == bool(digest):
        return _dumps(
            {
                "ok": False,
                "error": "provide exactly one of path or hash",
            }
        )
    argv = ["sign_file", "--addressee", addressee]
    payload: dict[str, Any] = {"addressee": addressee}
    if path:
        argv.extend(["--path", str(path)])
        payload["path"] = str(path)
    if digest:
        argv.extend(["--hash", str(digest)])
        payload["hash"] = str(digest)
    if args.get("mode"):
        argv.extend(["--mode", str(args["mode"])])
        payload["mode"] = str(args["mode"])
    if args.get("claim"):
        argv.extend(["--claim", str(args["claim"])])
        payload["claimType"] = str(args["claim"])
    if args.get("claim_statement"):
        argv.extend(["--claim-statement", str(args["claim_statement"])])
        payload["claimStatement"] = str(args["claim_statement"])
    if args.get("use_sign_hash"):
        argv.append("--use-sign-hash")
        payload["useSignHash"] = True
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
        payload["baseUrl"] = str(args["base"])
    if args.get("allow_legacy"):
        argv.append("--allow-legacy")
        payload["allowLegacy"] = True
    return _dumps(
        node_bridge.sidecar_route_or_idcp("POST", "/v1/sign_file", payload, argv)
    )


def identyclaw_witness_hash(args: dict, **kwargs) -> str:
    addressee = str(args.get("addressee") or "").strip()
    if not addressee:
        return _dumps({"ok": False, "error": "addressee is required"})
    path = args.get("path")
    digest = args.get("hash")
    if bool(path) == bool(digest):
        return _dumps(
            {
                "ok": False,
                "error": "provide exactly one of path or hash",
            }
        )
    argv = ["witness_hash", "--addressee", addressee]
    payload: dict[str, Any] = {"addressee": addressee}
    if path:
        argv.extend(["--path", str(path)])
        payload["path"] = str(path)
    if digest:
        argv.extend(["--hash", str(digest)])
        payload["hash"] = str(digest)
    if args.get("mode"):
        argv.extend(["--mode", str(args["mode"])])
        payload["mode"] = str(args["mode"])
    if args.get("claim_statement"):
        argv.extend(["--claim-statement", str(args["claim_statement"])])
        payload["claimStatement"] = str(args["claim_statement"])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
        payload["baseUrl"] = str(args["base"])
    if args.get("allow_legacy"):
        argv.append("--allow-legacy")
        payload["allowLegacy"] = True
    return _dumps(
        node_bridge.sidecar_route_or_idcp("POST", "/v1/witness_hash", payload, argv)
    )


def identyclaw_verify_file(args: dict, **kwargs) -> str:
    sig = str(args.get("sig") or "").strip()
    if not sig:
        return _dumps({"ok": False, "error": "sig is required"})
    if not args.get("path") and not args.get("hash"):
        return _dumps({"ok": False, "error": "provide path and/or hash"})
    argv = ["verify_file", "--sig", sig]
    payload: dict[str, Any] = {"sig": sig}
    if args.get("path"):
        argv.extend(["--path", str(args["path"])])
        payload["path"] = str(args["path"])
    if args.get("hash"):
        argv.extend(["--hash", str(args["hash"])])
        payload["hash"] = str(args["hash"])
    if args.get("api_pubkey"):
        argv.extend(["--api-pubkey", str(args["api_pubkey"])])
        payload["apiPublicKey"] = str(args["api_pubkey"])
    if args.get("expected"):
        argv.extend(["--expected", str(args["expected"])])
        payload["expectedAddressee"] = str(args["expected"])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
        payload["baseUrl"] = str(args["base"])
    if args.get("skip_hmac_api"):
        argv.append("--skip-hmac-api")
        payload["skipHmacApi"] = True
    # --rpc (on-chain binding) and --skip-tip-check are idcp-only verifications
    # with no sidecar route — go straight to the CLI spelling for them.
    if args.get("rpc") or args.get("skip_tip_check"):
        if args.get("rpc"):
            argv.append("--rpc")
        if args.get("skip_tip_check"):
            argv.append("--skip-tip-check")
        return _dumps(node_bridge.run_idcp(argv))
    return _dumps(
        node_bridge.sidecar_route_or_idcp("POST", "/v1/verify_file", payload, argv)
    )


def identyclaw_encode_qr(args: dict, **kwargs) -> str:
    argv = ["encode_qr"]
    text = args.get("text") or args.get("hola")
    if text:
        argv.extend(["--text", str(text)])
    if args.get("verify_origin"):
        argv.extend(["--verify-origin", str(args["verify_origin"])])
    if args.get("expect"):
        argv.extend(["--expected", str(args["expect"])])
    if args.get("destinatary"):
        argv.extend(["--destinatary", str(args["destinatary"])])
    if args.get("width") is not None:
        argv.extend(["--width", str(args["width"])])
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_decode_qr(args: dict, **kwargs) -> str:
    text = str(args.get("text") or "").strip()
    if not text:
        return _dumps({"ok": False, "error": "text is required"})
    argv = ["decode_qr", "--text", text]
    if args.get("verify_origin"):
        argv.extend(["--verify-origin", str(args["verify_origin"])])
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_encode_mfsk(args: dict, **kwargs) -> str:
    # Model schema has no `out` (catalog review: no arbitrary write path).
    # Operators may still use `hermes identyclaw encode_mfsk --out` via CLI.
    argv = ["encode_mfsk"]
    text = args.get("text") or args.get("hola")
    if text:
        argv.extend(["--text", str(text)])
    if args.get("sample_rate") is not None:
        argv.extend(["--sample-rate", str(args["sample_rate"])])
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_decode_mfsk(args: dict, **kwargs) -> str:
    pcm = str(args.get("pcm_base64") or "").strip()
    wav = str(args.get("wav") or args.get("path") or "").strip()
    if not pcm and not wav:
        return _dumps({"ok": False, "error": "pcm_base64 or wav is required"})
    argv = ["decode_mfsk"]
    if pcm:
        argv.extend(["--pcm-base64", pcm])
    if wav:
        argv.extend(["--wav", wav])
    if args.get("sample_rate") is not None:
        argv.extend(["--sample-rate", str(args["sample_rate"])])
    if args.get("sof_offset") is not None:
        argv.extend(["--sof-offset", str(args["sof_offset"])])
    return _dumps(node_bridge.run_idcp(argv))

