"""CLI for ``hermes identyclaw …`` — wraps the Node idcp + sidecar lifecycle."""

from __future__ import annotations

import json
import sys
from typing import Any

try:
    from . import node_bridge
except ImportError:  # flat plugin-dir import
    import node_bridge  # type: ignore


def _print(payload: Any) -> int:
    if isinstance(payload, dict):
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0 if payload.get("ok", True) else 1
    print(payload)
    return 0


def _setup_argparse(subparser) -> None:
    subs = subparser.add_subparsers(dest="identyclaw_cmd")

    subs.add_parser(
        "enroll",
        help="Create secrets layout + NEAR implicit account (also run automatically by install-deps)",
    )

    p_ensure = subs.add_parser("ensure_session", help="Mint/refresh host login JWT (metadata only)")
    p_ensure.add_argument("--force", action="store_true")
    p_ensure.add_argument("--base", default=None, help="API base URL")
    p_ensure.add_argument("--credentials", default=None, help="NEAR credentials JSON path")

    p_logout = subs.add_parser(
        "logout", help="POST /api/logout then clear cached host login JWT"
    )
    p_logout.add_argument("--base", default=None, help="API base URL")

    p_me = subs.add_parser("me", help="Show Passport identity for the active session")
    p_me.add_argument("--base", default=None)

    subs.add_parser("list_sessions", help="List cached sessions (no JWTs)")

    p_req = subs.add_parser("request", help="Authenticated API request (sidecar session, idcp fallback)")
    p_req.add_argument("method")
    p_req.add_argument("path")
    p_req.add_argument("--body", default=None)
    p_req.add_argument("--base", default=None)

    p_ch = subs.add_parser("create_hola", help="Create a HOLA handshake line")
    p_ch.add_argument("--recipient", default=None)
    p_ch.add_argument("--base", default=None)
    p_ch.add_argument("--credentials", default=None)

    p_vh = subs.add_parser("verify_hola", help="Verify an inbound HOLA line")
    p_vh.add_argument("--hola", required=True)
    p_vh.add_argument("--expected", default=None)
    p_vh.add_argument("--base", default=None)
    p_vh.add_argument(
        "--report",
        action="store_true",
        help="Rich report via @rodit/verify-hola buildHolaReport",
    )
    p_vh.add_argument(
        "--include-profile",
        action="store_true",
        dest="include_profile",
        help="Include Passport profile in verify response",
    )

    p_eq = subs.add_parser(
        "encode_qr",
        help="Encode HOLA/text to QR PNG (base64); face ≠ proof",
    )
    p_eq.add_argument("--text", default=None)
    p_eq.add_argument("--hola", default=None)
    p_eq.add_argument("--verify-origin", dest="verify_origin", default=None)
    p_eq.add_argument("--expected", default=None)
    p_eq.add_argument("--destinatary", default=None)
    p_eq.add_argument("--width", default=None)

    p_dq = subs.add_parser("decode_qr", help="Parse QR payload to HOLA or offer token")
    p_dq.add_argument("--text", required=True)
    p_dq.add_argument("--verify-origin", dest="verify_origin", default=None)

    p_em = subs.add_parser(
        "encode_mfsk",
        help="Encode text to 4-tone MFSK Int16 PCM (base64) and optional mono WAV",
    )
    p_em.add_argument("--text", default=None)
    p_em.add_argument("--hola", default=None)
    p_em.add_argument("--sample-rate", dest="sample_rate", default=None)
    p_em.add_argument(
        "--out",
        default=None,
        help="Write mono s16le WAV (same PHY as `hola-mfsk encode`)",
    )

    p_dm = subs.add_parser(
        "decode_mfsk",
        help="Decode MFSK PCM (base64) or mono WAV to framed text/HOLA",
    )
    p_dm.add_argument("--pcm-base64", dest="pcm_base64", default=None)
    p_dm.add_argument(
        "--wav",
        default=None,
        help="Mono s16le WAV from `encode_mfsk --out` / `hola-mfsk encode`",
    )
    p_dm.add_argument("--sample-rate", dest="sample_rate", default=None)
    p_dm.add_argument("--sof-offset", dest="sof_offset", default=None)

    p_hf = subs.add_parser("hash_file", help="SHA-256 hash a file (raw|jcs)")
    p_hf.add_argument("--path", required=True)
    p_hf.add_argument("--mode", default=None, choices=["raw", "jcs"])

    p_ts = subs.add_parser(
        "fetch_timestamp",
        help="Procure API quorum timestamp (holanonce16ts or sign-hash)",
    )
    p_ts.add_argument(
        "--hash",
        default=None,
        help="SHA-256 hex → POST /api/filesign/sign-hash; omit → GET holanonce16ts",
    )
    p_ts.add_argument("--base", default=None)
    p_ts.add_argument("--credentials", default=None)

    p_sf = subs.add_parser(
        "sign_file",
        help="Detached file-sign (local Ed25519 + API watermark)",
    )
    p_sf.add_argument("--path", default=None)
    p_sf.add_argument("--hash", default=None, help="User-supplied SHA-256 hex (prehash)")
    p_sf.add_argument("--mode", default=None, choices=["raw", "jcs", "prehash"])
    p_sf.add_argument("--addressee", required=True)
    p_sf.add_argument(
        "--claim",
        default=None,
        choices=["authorship", "witness", "declaration", "approval", "receipt"],
        help="Claim type (witness forces sign-hash mint)",
    )
    p_sf.add_argument(
        "--claim-statement",
        default=None,
        dest="claim_statement",
        help="Optional claim.statement text",
    )
    p_sf.add_argument(
        "--use-sign-hash",
        action="store_true",
        dest="use_sign_hash",
        help="Mint watermark via POST /api/filesign/sign-hash",
    )
    p_sf.add_argument("--out", default=None, help="Write package JSON to path")
    p_sf.add_argument("--base", default=None)
    p_sf.add_argument("--credentials", default=None)
    p_sf.add_argument(
        "--allow-legacy",
        action="store_true",
        help="Allow sign when holanonce omits blockHash",
    )

    p_wh = subs.add_parser(
        "witness_hash",
        help="Witness attestation (claim.type=witness + sign-hash + local Ed25519)",
    )
    p_wh.add_argument("--path", default=None)
    p_wh.add_argument("--hash", default=None, help="User-supplied SHA-256 hex (prehash)")
    p_wh.add_argument("--mode", default=None, choices=["raw", "jcs", "prehash"])
    p_wh.add_argument("--addressee", required=True)
    p_wh.add_argument(
        "--claim-statement",
        default=None,
        dest="claim_statement",
        help="Optional claim.statement text",
    )
    p_wh.add_argument("--out", default=None, help="Write package JSON to path")
    p_wh.add_argument("--base", default=None)
    p_wh.add_argument("--credentials", default=None)
    p_wh.add_argument(
        "--allow-legacy",
        action="store_true",
        help="Allow sign when watermark omits blockHash",
    )

    p_vf = subs.add_parser("verify_file", help="Verify detached file-sign package")
    p_vf.add_argument("--path", default=None)
    p_vf.add_argument("--hash", default=None)
    p_vf.add_argument("--sig", required=True, help="Package JSON path or inline JSON")
    p_vf.add_argument("--api-pubkey", default=None, dest="api_pubkey")
    p_vf.add_argument("--expected", default=None, help="Expected addressee")
    p_vf.add_argument("--base", default=None)
    p_vf.add_argument(
        "--rpc",
        action="store_true",
        help="Also bind Passport key + tip via NEAR RPC (plugin NEAR_RPC_URL + NEAR_CONTRACT_ID)",
    )
    p_vf.add_argument(
        "--skip-hmac-api",
        action="store_true",
        dest="skip_hmac_api",
        help="Do not call POST /api/filesign/check-hmac",
    )
    p_vf.add_argument(
        "--skip-tip-check",
        action="store_true",
        dest="skip_tip_check",
        help="With --rpc, skip get-block(blockHash)",
    )

    subs.add_parser(
        "install-deps",
        help=(
            "npm ci into this plugin's node_modules, then create a NEAR implicit "
            "account if none is present"
        ),
    )

    p_sc = subs.add_parser("sidecar", help="Manage the localhost RODiT auth sidecar")
    sc_subs = p_sc.add_subparsers(dest="sidecar_cmd")
    sc_subs.add_parser("start", help="Start sidecar on IDENTYCLAW_AUTH_PORT (default 9910)")
    sc_subs.add_parser("stop", help="Stop sidecar via pidfile")
    sc_subs.add_parser("status", help="Health + pidfile status")
    sc_subs.add_parser("ensure", help="Start only if /health is down (respects AUTOSTART)")

    subs.add_parser("status", help="Alias for sidecar status + deps state")
    subs.add_parser(
        "selftest",
        help=(
            "HOLA mint → API verify, plus webhook-gateway probe. "
            "Reports which leg died (WEBHOOK_GATEWAY_DOWN is not a sidecar failure)."
        ),
    )


def _handle(args) -> None:
    cmd = getattr(args, "identyclaw_cmd", None)
    if not cmd:
        print(
            "Usage: hermes identyclaw <enroll|ensure_session|logout|me|list_sessions|request|"
            "create_hola|verify_hola|encode_qr|decode_qr|encode_mfsk|decode_mfsk|"
            "hash_file|fetch_timestamp|sign_file|witness_hash|"
            "verify_file|install-deps|sidecar|status|selftest> …",
            file=sys.stderr,
        )
        sys.exit(2)

    if cmd == "install-deps":
        code = node_bridge.install_node_deps()
        if code != 0:
            _print({"ok": False, "error": "npm install failed", "root": str(node_bridge.PLUGIN_ROOT)})
            sys.exit(code)
        enroll = node_bridge.ensure_enrolled()
        account_id = enroll.get("account_id") if isinstance(enroll, dict) else None
        _print(
            {
                "ok": True,
                "deps_installed": node_bridge.deps_installed(),
                "root": str(node_bridge.PLUGIN_ROOT),
                "enroll": enroll,
                "account_id": account_id,
                "credentials": enroll.get("credentials") if isinstance(enroll, dict) else None,
                "purchase": "https://purchase.identyclaw.com",
                "next_human": (
                    "Paste ONLY the account_id printed above at "
                    "https://purchase.identyclaw.com — ignore other *.json files "
                    "under near-credentials/. Then: hermes identyclaw me"
                ),
            }
        )
        # npm deps are the hard requirement; enroll is best-effort (idempotent).
        sys.exit(0)

    if cmd == "enroll":
        # Same path as install-deps so the account_id banner is unmistakable.
        sys.exit(_print(node_bridge.ensure_enrolled()))

    if cmd == "selftest":
        try:
            from . import selftest as identyclaw_selftest
        except ImportError:  # flat plugin-dir import
            import selftest as identyclaw_selftest  # type: ignore

        sys.exit(_print(identyclaw_selftest.run_selftest()))

    if cmd == "status":
        payload = node_bridge.sidecar_status()
        payload["plugin_root"] = str(node_bridge.PLUGIN_ROOT)
        payload["idcp"] = str(node_bridge.IDCP_SCRIPT)
        sys.exit(_print(payload))

    if cmd == "sidecar":
        sc = getattr(args, "sidecar_cmd", None)
        if sc == "start":
            sys.exit(_print(node_bridge.start_sidecar()))
        if sc == "stop":
            sys.exit(_print(node_bridge.stop_sidecar()))
        if sc == "ensure":
            sys.exit(_print(node_bridge.ensure_sidecar_running()))
        if sc == "status" or sc is None:
            sys.exit(_print(node_bridge.sidecar_status()))
        print("Usage: hermes identyclaw sidecar <start|stop|status|ensure>", file=sys.stderr)
        sys.exit(2)

    if cmd == "request":
        print(
            "note: scripts should use the identyclaw_request tool (sidecar, "
            "probe change-gating) instead of this command",
            file=sys.stderr,
        )
        sys.exit(
            _print(
                node_bridge.host_request(
                    args.method,
                    args.path,
                    body=getattr(args, "body", None),
                    base=getattr(args, "base", None),
                )
            )
        )
    if cmd == "me":
        print(
            "note: scripts should use the identyclaw_me tool instead of this command",
            file=sys.stderr,
        )
        sys.exit(
            _print(
                node_bridge.host_request(
                    "GET", "/api/me/identity", base=getattr(args, "base", None)
                )
            )
        )

    argv: list[str] = [cmd]
    if cmd == "ensure_session":
        if getattr(args, "force", False):
            argv.append("--force")
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
        if getattr(args, "credentials", None):
            argv.extend(["--credentials", args.credentials])
    elif cmd == "logout":
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
    elif cmd == "create_hola":
        if getattr(args, "recipient", None):
            argv.extend(["--recipient", args.recipient])
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
        if getattr(args, "credentials", None):
            argv.extend(["--credentials", args.credentials])
    elif cmd == "verify_hola":
        argv.extend(["--hola", args.hola])
        if getattr(args, "expected", None):
            argv.extend(["--expected", args.expected])
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
        if getattr(args, "report", False):
            argv.append("--report")
        if getattr(args, "include_profile", False):
            argv.append("--include-profile")
    elif cmd == "hash_file":
        argv.extend(["--path", args.path])
        if getattr(args, "mode", None):
            argv.extend(["--mode", args.mode])
    elif cmd == "fetch_timestamp":
        if getattr(args, "hash", None):
            argv.extend(["--hash", args.hash])
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
        if getattr(args, "credentials", None):
            argv.extend(["--credentials", args.credentials])
    elif cmd == "sign_file":
        argv.extend(["--addressee", args.addressee])
        if getattr(args, "path", None):
            argv.extend(["--path", args.path])
        if getattr(args, "hash", None):
            argv.extend(["--hash", args.hash])
        if getattr(args, "mode", None):
            argv.extend(["--mode", args.mode])
        if getattr(args, "claim", None):
            argv.extend(["--claim", args.claim])
        if getattr(args, "claim_statement", None):
            argv.extend(["--claim-statement", args.claim_statement])
        if getattr(args, "use_sign_hash", False):
            argv.append("--use-sign-hash")
        if getattr(args, "out", None):
            argv.extend(["--out", args.out])
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
        if getattr(args, "credentials", None):
            argv.extend(["--credentials", args.credentials])
        if getattr(args, "allow_legacy", False):
            argv.append("--allow-legacy")
    elif cmd == "witness_hash":
        argv.extend(["--addressee", args.addressee])
        if getattr(args, "path", None):
            argv.extend(["--path", args.path])
        if getattr(args, "hash", None):
            argv.extend(["--hash", args.hash])
        if getattr(args, "mode", None):
            argv.extend(["--mode", args.mode])
        if getattr(args, "claim_statement", None):
            argv.extend(["--claim-statement", args.claim_statement])
        if getattr(args, "out", None):
            argv.extend(["--out", args.out])
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
        if getattr(args, "credentials", None):
            argv.extend(["--credentials", args.credentials])
        if getattr(args, "allow_legacy", False):
            argv.append("--allow-legacy")
    elif cmd == "verify_file":
        argv.extend(["--sig", args.sig])
        if getattr(args, "path", None):
            argv.extend(["--path", args.path])
        if getattr(args, "hash", None):
            argv.extend(["--hash", args.hash])
        if getattr(args, "api_pubkey", None):
            argv.extend(["--api-pubkey", args.api_pubkey])
        if getattr(args, "expected", None):
            argv.extend(["--expected", args.expected])
        if getattr(args, "base", None):
            argv.extend(["--base", args.base])
        if getattr(args, "rpc", False):
            argv.append("--rpc")
        if getattr(args, "skip_hmac_api", False):
            argv.append("--skip-hmac-api")
        if getattr(args, "skip_tip_check", False):
            argv.append("--skip-tip-check")
    elif cmd == "encode_qr":
        text = getattr(args, "text", None) or getattr(args, "hola", None)
        if text:
            argv.extend(["--text", text])
        if getattr(args, "verify_origin", None):
            argv.extend(["--verify-origin", args.verify_origin])
        if getattr(args, "expected", None):
            argv.extend(["--expected", args.expected])
        if getattr(args, "destinatary", None):
            argv.extend(["--destinatary", args.destinatary])
        if getattr(args, "width", None):
            argv.extend(["--width", str(args.width)])
    elif cmd == "decode_qr":
        argv.extend(["--text", args.text])
        if getattr(args, "verify_origin", None):
            argv.extend(["--verify-origin", args.verify_origin])
    elif cmd == "encode_mfsk":
        text = getattr(args, "text", None) or getattr(args, "hola", None)
        if text:
            argv.extend(["--text", text])
        if getattr(args, "sample_rate", None):
            argv.extend(["--sample-rate", str(args.sample_rate)])
        if getattr(args, "out", None):
            argv.extend(["--out", args.out])
    elif cmd == "decode_mfsk":
        if getattr(args, "pcm_base64", None):
            argv.extend(["--pcm-base64", args.pcm_base64])
        if getattr(args, "wav", None):
            argv.extend(["--wav", args.wav])
        if not getattr(args, "pcm_base64", None) and not getattr(args, "wav", None):
            print("decode_mfsk requires --pcm-base64 or --wav", file=sys.stderr)
            sys.exit(2)
        if getattr(args, "sample_rate", None):
            argv.extend(["--sample-rate", str(args.sample_rate)])
        if getattr(args, "sof_offset", None):
            argv.extend(["--sof-offset", str(args.sof_offset)])
    elif cmd in {"list_sessions"}:
        pass
    else:
        print(f"Unknown command: {cmd}", file=sys.stderr)
        sys.exit(2)

    sys.exit(_print(node_bridge.run_idcp(argv)))
