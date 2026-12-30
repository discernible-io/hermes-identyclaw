"""IdentyClaw optional presence — LiveKit/Anam + Recall (thin Hermes HTTP client)."""

from __future__ import annotations

import logging
from pathlib import Path

logger = logging.getLogger(__name__)

__all__ = ["register"]


def register(ctx) -> None:
    """Register presence_* tools, CLI, and skill. No Anam/LiveKit/Recall secrets here."""
    try:
        from .cli import _handle, _setup_argparse
        from .tools import approve_meeting_join, register_tools
    except ImportError:
        from cli import _handle, _setup_argparse  # type: ignore
        from tools import approve_meeting_join, register_tools  # type: ignore

    try:
        register_tools(ctx)
    except Exception:
        logger.warning("identyclaw-presence: failed to register tools", exc_info=True)

    try:
        ctx.register_hook("pre_tool_call", approve_meeting_join)
    except Exception:
        logger.warning("identyclaw-presence: failed to register meeting approval hook", exc_info=True)

    try:
        ctx.register_cli_command(
            name="presence",
            help="IdentyClaw presence: LiveKit/Anam or Recall meetings (secrets on worker)",
            setup_fn=_setup_argparse,
            handler_fn=_handle,
            description=(
                "Thin client for the worker presence control plane "
                "(IDENTYCLAW_PRESENCE_CONTROL_URL). Channels: livekit (default) and "
                "recall (Zoom/Teams/Meet). Face ≠ proof — install only if you want "
                "agent-face or meeting join. Core Passport is identyclaw-auth alone."
            ),
        )
    except Exception:
        logger.warning("identyclaw-presence: failed to register CLI", exc_info=True)

    skill_md = (
        Path(__file__).resolve().parent / "skills" / "identyclaw-presence" / "SKILL.md"
    )
    if skill_md.is_file():
        try:
            ctx.register_skill("identyclaw-presence", skill_md)
        except Exception:
            logger.warning(
                "identyclaw-presence: failed to register skill", exc_info=True
            )
    else:
        logger.warning("identyclaw-presence: skill missing at %s", skill_md)
