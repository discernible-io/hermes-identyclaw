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
