"""Gateway admission helpers for sidecar-verified identyclaw_hooks signers."""

from __future__ import annotations

import os

# Hermes gateway.authz_mixin._TRUTHY — "on" is not admitted.
_TRUTHY = {"true", "1", "yes"}


def hooks_allowed_users() -> set[str]:
    raw = (os.getenv("IDENTYCLAW_HOOKS_ALLOWED_USERS") or "").strip()
    return {part.strip() for part in raw.split(",") if part.strip()}


def _env_truthy(name: str) -> bool:
    return (os.getenv(name) or "").strip().lower() in _TRUTHY


def hooks_allow_all_users() -> bool:
    """True when the platform allow-all flag matches A2A_ALLOW_ALL_USERS semantics."""
    return _env_truthy("IDENTYCLAW_HOOKS_ALLOW_ALL_USERS")


def hooks_signer_admitted(signer_id: str) -> bool:
    """Mirror Hermes gateway authz for identyclaw_hooks.

    The adapter answers 200 after sidecar verification. The gateway then
    applies IDENTYCLAW_HOOKS_ALLOW_ALL_USERS, then IDENTYCLAW_HOOKS_ALLOWED_USERS.
    An empty allowlist is default-deny unless GATEWAY_ALLOW_ALL_USERS is true.
    """
    if hooks_allow_all_users():
        return True
    allowed = hooks_allowed_users()
    if "*" in allowed or signer_id in allowed:
        return True
    if allowed:
        return False
    return _env_truthy("GATEWAY_ALLOW_ALL_USERS")
