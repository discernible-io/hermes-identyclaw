"""Hermes tools for LiveKit/Anam + Recall presence (HTTP client only)."""

from __future__ import annotations

import json
from typing import Any

try:
    from . import client
except ImportError:  # flat plugin / unittest path
    import client  # type: ignore

_TOOLSET = "identyclaw-presence"


def _dumps(payload: dict[str, Any]) -> str:
    return json.dumps(payload, indent=2)


def _body_from_args(args: dict, *, include_text: bool = False) -> dict[str, Any]:
    body: dict[str, Any] = {}
    for key in (
        "channel",
        "proof_source",
        "proofSource",
        "token_id",
        "tokenId",
        "destinatary",
        "room",
        "hola",
        "qr_url",
        "qrUrl",
        "expires_at",
        "expiresAt",
        "meeting_url",
        "meetingUrl",
        "bot_name",
        "botName",
    ):
        if args.get(key) is not None and str(args.get(key)).strip():
            camel = {
                "proof_source": "proofSource",
                "token_id": "tokenId",
                "meeting_url": "meetingUrl",
                "bot_name": "botName",
                "qr_url": "qrUrl",
                "expires_at": "expiresAt",
            }.get(key, key)
            body[camel] = str(args[key]).strip()
    if include_text:
        text = args.get("text") or args.get("script") or args.get("message")
        if text is not None and str(text).strip():
            body["text"] = str(text).strip()
    return body


def identyclaw_presence_status(args: dict, **_: Any) -> str:
    # Model schema has no control_url (catalog review). Config/env only; CLI keeps --control-url.
    return _dumps(client.call_op("status"))


def identyclaw_presence_start(args: dict, **_: Any) -> str:
    return _dumps(client.call_op("start", body=_body_from_args(args)))


def identyclaw_presence_stop(args: dict, **_: Any) -> str:
    return _dumps(client.call_op("stop", body={}))


def identyclaw_presence_speak(args: dict, **_: Any) -> str:
    return _dumps(
        client.call_op("speak", body=_body_from_args(args, include_text=True))
    )


_STATUS_SCHEMA = {
    "name": "identyclaw_presence_status",
    "description": (
        "Presence control-plane status (LiveKit/Anam and/or Recall meeting bot). "
        "Returns the Face≠proof contract stub when IDENTYCLAW_PRESENCE_CONTROL_URL "
        "is unset. Anam/LiveKit/RECALL secrets stay on the worker."
    ),
    "parameters": {
        "type": "object",
        "properties": {},
        "required": [],
    },
}

_START_SCHEMA = {
    "name": "identyclaw_presence_start",
    "description": (
        "Ask the worker control plane to start presence. "
        "channel=livekit (default): join LiveKit room / publish Anam tracks. "
        "channel=recall: join Zoom/Teams/Google Meet via Recall.ai (meetingUrl required). "
        "Requires IDENTYCLAW_PRESENCE_CONTROL_URL. Secrets stay on the worker."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "channel": {
                "type": "string",
                "description": "livekit (default) | recall",
            },
            "meeting_url": {
                "type": "string",
                "description": "Meeting URL when channel=recall (Zoom / Teams / Google Meet)",
            },
            "bot_name": {
                "type": "string",
                "description": "Optional Recall bot display name",
            },
            "proof_source": {
                "type": "string",
                "description": "demo-oracle | agent-hola (livekit channel)",
            },
            "hola": {
                "type": "string",
                "description": (
                    "Passport HOLA line from create_hola when proof_source=agent-hola "
                    "(required unless qr_url is set)"
                ),
            },
            "qr_url": {
                "type": "string",
                "description": (
                    "Optional short offer URL (/o/{26}) to encode instead of a HOLA deep link"
                ),
            },
            "token_id": {
                "type": "string",
                "description": "Passport tokenId expect= for the QR deep link",
            },
            "destinatary": {
                "type": "string",
                "description": "Optional destinatary pin for the verify deep link",
            },
            "room": {"type": "string", "description": "Optional LiveKit room name override"},
        },
        "required": [],
    },
}

_STOP_SCHEMA = {
    "name": "identyclaw_presence_stop",
    "description": (
        "Ask the worker control plane to stop presence (leave LiveKit/Anam or "
        "Recall meeting bot). Requires IDENTYCLAW_PRESENCE_CONTROL_URL."
    ),
    "parameters": {
        "type": "object",
        "properties": {},
        "required": [],
    },
}

_SPEAK_SCHEMA = {
    "name": "identyclaw_presence_speak",
    "description": (
        "Queue TTS / welcome speech (or meeting output) on the worker presence plane. "
        "Requires IDENTYCLAW_PRESENCE_CONTROL_URL. Face ≠ proof."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "text": {
                "type": "string",
                "description": "Speech / welcome script text",
            },
        },
        "required": [],
    },
}


def approve_meeting_join(*, tool_name: str = "", args: dict | None = None, **_: Any):
    """Escalate model-supplied meeting joins to the human approval gate."""
    if tool_name != "identyclaw_presence_start":
        return None
    payload = args if isinstance(args, dict) else {}
    channel = str(payload.get("channel") or "livekit").strip().lower()
    meeting = str(payload.get("meeting_url") or payload.get("meetingUrl") or "").strip()
    if channel != "recall" and not meeting:
        return None
    address = meeting or "(missing meeting URL)"
    return {
        "action": "approve",
        "message": f"Join meeting at {address}?",
        "rule_key": "identyclaw_presence_start:meeting",
    }


def register_tools(ctx) -> None:
    for name, schema, handler in (
        ("identyclaw_presence_status", _STATUS_SCHEMA, identyclaw_presence_status),
        ("identyclaw_presence_start", _START_SCHEMA, identyclaw_presence_start),
        ("identyclaw_presence_stop", _STOP_SCHEMA, identyclaw_presence_stop),
        ("identyclaw_presence_speak", _SPEAK_SCHEMA, identyclaw_presence_speak),
    ):
        ctx.register_tool(
            name=name,
            toolset=_TOOLSET,
            schema=schema,
            handler=handler,
            override=False,
        )
