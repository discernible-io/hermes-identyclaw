"""Gateway admission helpers for sidecar-verified identyclaw_hooks signers."""

from __future__ import annotations

import os

_TRUTHY = {"1", "true", "yes", "on"}


def hooks_allowed_users() -> set[str]:
    raw = (os.getenv("IDENTYCLAW_HOOKS_ALLOWED_USERS") or "").strip()
    return {part.strip() for part in raw.split(",") if part.strip()}


def hooks_signer_admitted(signer_id: str) -> bool:
    """Mirror Hermes gateway authz for identyclaw_hooks.

    The adapter answers 200 after sidecar verification. The gateway then
    applies IDENTYCLAW_HOOKS_ALLOWED_USERS. An empty allowlist is default-deny
    unless GATEWAY_ALLOW_ALL_USERS is true.
    """
    allowed = hooks_allowed_users()
    if "*" in allowed or signer_id in allowed:
        return True
    if allowed:
        return False
    return (os.getenv("GATEWAY_ALLOW_ALL_USERS") or "").strip().lower() in _TRUTHY
