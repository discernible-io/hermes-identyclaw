"""CLI: hermes presence <status|start|stop|speak>."""

from __future__ import annotations

import json
import sys
from typing import Any, Optional

try:
    from . import client
except ImportError:  # flat plugin / unittest path
    import client  # type: ignore


def _print(payload: dict[str, Any]) -> int:
    print(json.dumps(payload, indent=2))
    return 0 if payload.get("ok") else 1


def _setup_argparse(parser) -> None:
    subs = parser.add_subparsers(dest="presence_cmd")

    p_status = subs.add_parser(
        "status",
        help="Presence control-plane status (contract stub if URL unset)",
    )
    p_status.add_argument("--control-url", dest="control_url", default=None)

    p_start = subs.add_parser(
        "start",
        help="POST {control}/start (channel=livekit|recall)",
    )
    p_start.add_argument("--control-url", dest="control_url", default=None)
    p_start.add_argument(
        "--channel",
        default=None,
        help="livekit (default) or recall",
    )
    p_start.add_argument(
        "--meeting-url",
        dest="meeting_url",
        default=None,
        help="Meeting URL when --channel=recall",
    )
    p_start.add_argument(
        "--bot-name",
        dest="bot_name",
        default=None,
        help="Optional Recall bot display name",
    )
    p_start.add_argument("--proof-source", dest="proof_source", default=None)
    p_start.add_argument(
        "--hola",
        default=None,
        help="Passport HOLA line when --proof-source=agent-hola",
    )
    p_start.add_argument(
        "--qr-url",
        dest="qr_url",
        default=None,
        help="Optional offer URL (/o/{26}) instead of a HOLA deep link",
    )
    p_start.add_argument("--token-id", dest="token_id", default=None)
    p_start.add_argument("--destinatary", default=None)
    p_start.add_argument("--room", default=None)

    p_stop = subs.add_parser("stop", help="POST {control}/stop")
    p_stop.add_argument("--control-url", dest="control_url", default=None)

    p_speak = subs.add_parser("speak", help="POST {control}/speak")
    p_speak.add_argument("--control-url", dest="control_url", default=None)
    p_speak.add_argument("--text", default=None, help="Speech / welcome script")


def _handle(args) -> None:
    cmd = getattr(args, "presence_cmd", None)
    if not cmd:
        print(
            "Usage: hermes presence <status|start|stop|speak> [--control-url URL] …",
            file=sys.stderr,
        )
        sys.exit(2)

    control_url: Optional[str] = getattr(args, "control_url", None)
    if cmd == "status":
        sys.exit(_print(client.call_op("status", control_url=control_url)))
    if cmd == "stop":
        sys.exit(_print(client.call_op("stop", control_url=control_url, body={})))
    if cmd == "start":
        body: dict[str, Any] = {}
        if getattr(args, "channel", None):
            body["channel"] = str(args.channel).strip()
        if getattr(args, "meeting_url", None):
            body["meetingUrl"] = str(args.meeting_url).strip()
        if getattr(args, "bot_name", None):
            body["botName"] = str(args.bot_name).strip()
        if getattr(args, "proof_source", None):
            body["proofSource"] = str(args.proof_source).strip()
        if getattr(args, "hola", None):
            body["hola"] = str(args.hola).strip()
        if getattr(args, "qr_url", None):
            body["qrUrl"] = str(args.qr_url).strip()
        if getattr(args, "token_id", None):
            body["tokenId"] = str(args.token_id).strip()
        if getattr(args, "destinatary", None):
            body["destinatary"] = str(args.destinatary).strip()
        if getattr(args, "room", None):
            body["room"] = str(args.room).strip()
        sys.exit(_print(client.call_op("start", control_url=control_url, body=body)))
    if cmd == "speak":
        body = {}
        if getattr(args, "text", None):
            body["text"] = str(args.text).strip()
        sys.exit(_print(client.call_op("speak", control_url=control_url, body=body)))

    print(f"Unknown command: {cmd}", file=sys.stderr)
    sys.exit(2)
