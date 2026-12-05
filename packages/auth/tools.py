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
    if args.get("force"):
        argv.append("--force")
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_logout(args: dict, **kwargs) -> str:
    argv = ["logout"]
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_me(args: dict, **kwargs) -> str:
    argv = ["me"]
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_list_sessions(args: dict, **kwargs) -> str:
    return _dumps(node_bridge.run_idcp(["list_sessions"]))


def identyclaw_request(args: dict, **kwargs) -> str:
    method = str(args.get("method") or "").strip()
    path = str(args.get("path") or "").strip()
    if not method or not path:
        return _dumps({"ok": False, "error": "method and path are required"})
    argv = ["request", method, path]
    if args.get("body"):
        argv.extend(["--body", str(args["body"])])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    return _dumps(node_bridge.run_idcp(argv))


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
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_sidecar_status(args: dict, **kwargs) -> str:
    if args.get("ensure"):
        return _dumps(node_bridge.ensure_sidecar_running())
    return _dumps(node_bridge.sidecar_status())


def identyclaw_hash_file(args: dict, **kwargs) -> str:
    path = str(args.get("path") or "").strip()
    if not path:
        return _dumps({"ok": False, "error": "path is required"})
    argv = ["hash_file", "--path", path]
    if args.get("mode"):
        argv.extend(["--mode", str(args["mode"])])
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_fetch_timestamp(args: dict, **kwargs) -> str:
    argv = ["fetch_timestamp"]
    if args.get("hash"):
        argv.extend(["--hash", str(args["hash"])])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    return _dumps(node_bridge.run_idcp(argv))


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
    if path:
        argv.extend(["--path", str(path)])
    if digest:
        argv.extend(["--hash", str(digest)])
    if args.get("mode"):
        argv.extend(["--mode", str(args["mode"])])
    if args.get("claim"):
        argv.extend(["--claim", str(args["claim"])])
    if args.get("claim_statement"):
        argv.extend(["--claim-statement", str(args["claim_statement"])])
    if args.get("use_sign_hash"):
        argv.append("--use-sign-hash")
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    if args.get("allow_legacy"):
        argv.append("--allow-legacy")
    return _dumps(node_bridge.run_idcp(argv))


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
    if path:
        argv.extend(["--path", str(path)])
    if digest:
        argv.extend(["--hash", str(digest)])
    if args.get("mode"):
        argv.extend(["--mode", str(args["mode"])])
    if args.get("claim_statement"):
        argv.extend(["--claim-statement", str(args["claim_statement"])])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    if args.get("allow_legacy"):
        argv.append("--allow-legacy")
    return _dumps(node_bridge.run_idcp(argv))


def identyclaw_verify_file(args: dict, **kwargs) -> str:
    sig = str(args.get("sig") or "").strip()
    if not sig:
        return _dumps({"ok": False, "error": "sig is required"})
    if not args.get("path") and not args.get("hash"):
        return _dumps({"ok": False, "error": "provide path and/or hash"})
    argv = ["verify_file", "--sig", sig]
    if args.get("path"):
        argv.extend(["--path", str(args["path"])])
    if args.get("hash"):
        argv.extend(["--hash", str(args["hash"])])
    if args.get("api_pubkey"):
        argv.extend(["--api-pubkey", str(args["api_pubkey"])])
    if args.get("expected"):
        argv.extend(["--expected", str(args["expected"])])
    if args.get("base"):
        argv.extend(["--base", str(args["base"])])
    if args.get("rpc"):
        argv.append("--rpc")
    if args.get("skip_hmac_api"):
        argv.append("--skip-hmac-api")
    if args.get("skip_tip_check"):
        argv.append("--skip-tip-check")
    return _dumps(node_bridge.run_idcp(argv))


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
    argv = ["encode_mfsk"]
    text = args.get("text") or args.get("hola")
    if text:
        argv.extend(["--text", str(text)])
    if args.get("sample_rate") is not None:
        argv.extend(["--sample-rate", str(args["sample_rate"])])
    out = args.get("out") or args.get("wav")
    if out:
        argv.extend(["--out", str(out)])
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


def identyclaw_presence_status(args: dict, **kwargs) -> str:
    argv = ["presence_status"]
    if args.get("control_url"):
        argv.extend(["--control-url", str(args["control_url"])])
    return _dumps(node_bridge.run_idcp(argv))
