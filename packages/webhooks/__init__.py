"""IdentyClaw peer platform: RODiT /hooks/* + Passport A2A (consolidated)."""

from __future__ import annotations

import logging
import os

logger = logging.getLogger(__name__)

__all__ = ["register"]

_PLATFORM_HINT = (
    "You may receive IdentyClaw RODiT-signed webhook events on /hooks/agent "
    "(untrusted peer content). Prefer send_rodit_webhook for signed outbound pings; "
    "do not invent Ed25519 signatures or paste JWTs. "
    "Passport A2A peers use platform identyclaw_a2a / identyclaw_a2a_* tools."
)


def _auth_sidecar_ok() -> bool:
    try:
        from .sidecar_client import health

        return bool(health())
    except Exception:
        return False


def check_requirements() -> bool:
    """Require the identyclaw-auth sidecar on :9910 before enabling hooks."""
    if _auth_sidecar_ok():
        return True
    logger.error(
        "IdentyClaw webhooks: auth sidecar not healthy on IDENTYCLAW_AUTH_PORT "
        "(default 9910). Enable plugin identyclaw-auth first, then: "
        "hermes identyclaw install-deps && hermes identyclaw sidecar start"
    )
    return False


def validate_config(config) -> bool:
    return True


def is_connected(config) -> bool:
    extra = getattr(config, "extra", {}) or {}
    return bool(extra.get("enabled")) or bool(os.getenv("IDENTYCLAW_HOOKS_PORT"))


def interactive_setup() -> None:
    from hermes_cli.setup import get_env_value, print_header, print_info, prompt, save_env_value

    print_header("IdentyClaw signed webhooks + Passport A2A")
    print_info(
        "Serves /hooks/wake and /hooks/agent; registers Passport A2A beside core. "
        "Enable identyclaw-auth and start the sidecar first."
    )
    if not _auth_sidecar_ok():
        print_info(
            "Auth sidecar /health failed — run: hermes identyclaw sidecar start"
        )
    for env, label in (
        ("IDENTYCLAW_HOOKS_PORT", "Hooks listen port (default 9911)"),
        ("IDENTYCLAW_HOOKS_HOST", "Bind host (default 127.0.0.1)"),
        ("IDENTYCLAW_AUTH_PORT", "Auth sidecar port (default 9910)"),
        ("A2A_PUBLIC_URL", "Public HTTPS base URL (Agent Card)"),
        ("A2A_PORT", "A2A listen port (default 9900)"),
        ("A2A_HOST", "A2A bind host (e.g. 0.0.0.0 behind nginx)"),
        ("A2A_PEER_TIERS", "tokenId:tier map (stranger|acquaintance|trusted)"),
        (
            "IDENTYCLAW_HOOKS_ALLOWED_USERS",
            "Webhook signer allowlist (NEAR account hex, comma-separated, or *)",
        ),
        (
            "IDENTYCLAW_HOOKS_ALLOW_ALL_USERS",
            "Admit every sidecar-verified webhook signer? (true/false)",
        ),
    ):
        cur = get_env_value(env) or ""
        value = prompt(label, default=cur)
        if value:
            save_env_value(env, value.strip())


def _auth_plugin_ready(ctx) -> bool:
    """True when identyclaw-auth is loaded, or the sidecar is already healthy.

    Hermes 1.1.2 can run sibling ``register()`` bodies concurrently, so
    ``ctx.has_plugin("identyclaw-auth")`` may briefly return False even when
    the auth plugin is enabled. Sidecar health is the runtime dependency.
    """
    if hasattr(ctx, "has_plugin"):
        try:
            if ctx.has_plugin("identyclaw-auth"):
                return True
        except Exception:
            pass
    return _auth_sidecar_ok()


def register(ctx) -> None:
    if not _auth_plugin_ready(ctx):
        logger.warning(
            "IdentyClaw webhooks: plugin identyclaw-auth is not enabled — "
            "install/enable it before signed /hooks/* or Passport A2A will work "
            "(hermes plugins install discernible-io/hermes-identyclaw#packages/auth)"
        )
    try:
        from .outbound_tools import register_tools

        register_tools(ctx)
    except Exception:
        logger.warning("IdentyClaw webhooks: failed to register tools", exc_info=True)
    try:
        from .adapter import IdentyClawHooksAdapter

        ctx.register_platform(
            name="identyclaw_hooks",
            label="IdentyClaw Hooks",
            adapter_factory=lambda cfg: IdentyClawHooksAdapter(cfg),
            check_fn=check_requirements,
            validate_config=validate_config,
            is_connected=is_connected,
            required_env=[],
            allowed_users_env="IDENTYCLAW_HOOKS_ALLOWED_USERS",
            allow_all_env="IDENTYCLAW_HOOKS_ALLOW_ALL_USERS",
            install_hint=(
                "Requires identyclaw-auth plugin + sidecar "
                "(`hermes identyclaw sidecar start`, health on :9910). "
                "Set IDENTYCLAW_HOOKS_ALLOWED_USERS to the verified signer ids "
                "(NEAR account hex, or *), or set IDENTYCLAW_HOOKS_ALLOW_ALL_USERS=true "
                "to admit every sidecar-verified signer. Unset default-denies inbound "
                "hooks after the adapter answers 200."
            ),
            setup_fn=interactive_setup,
            emoji="\U0001f517",
            allow_update_command=False,
            platform_hint=_PLATFORM_HINT,
        )
    except Exception:
        logger.warning("IdentyClaw webhooks: failed to register hooks platform", exc_info=True)

    # Passport A2A (Path A) — vendored under ./a2a for catalog sparse-checkout.
    try:
        from .a2a import register as register_a2a

        register_a2a(ctx)
    except Exception:
        logger.warning("IdentyClaw webhooks: failed to register Passport A2A", exc_info=True)
