"""Passport JWT security — authn-open ingress, authz-tiered elevated actions."""

from __future__ import annotations

import hmac
import logging
import os
import threading
from dataclasses import dataclass
from enum import Enum
from typing import Optional

from gateway.platforms._shared import profile_scoped as _profile_scoped

logger = logging.getLogger(__name__)

# Inbound JSON-RPC methods strangers may use (discovery + peer-scoped reads).
# Turn starts (message/send et al.) are trusted-only — see _TURN_METHODS.
_STRANGER_METHODS = frozenset(
    {
        "tasks/get",
        "tasks/list",
        "GetTask",
        "ListTasks",
        "agent/getAuthenticatedExtendedCard",
        "GetAuthenticatedExtendedCard",
    }
)

# Methods whose results must be filtered to the caller's peer id for stranger tier.
_PEER_SCOPED_METHODS = frozenset(
    {
        "tasks/get",
        "tasks/list",
        "GetTask",
        "ListTasks",
    }
)

# Agent-turn starts: trusted-only (owner opt-in via A2A_PEER_TIERS / legacy
# A2A_TRUSTED_PEERS). A Passport verifies who the peer is — not that the
# owner granted them tools — so strangers default to NO turns
# (delta review 2026-12-15, item 5).
_TURN_METHODS = frozenset(
    {
        "message/send",
        "message/stream",
        "SendMessage",
        "SendStreamingMessage",
    }
)

# Acquaintance may also request list/history-style reads already covered above;
# cancel / push-config stay trusted-only.
_TRUSTED_ONLY_METHODS = frozenset(
    {
        "tasks/cancel",
        "CancelTask",
        "tasks/subscribe",
        "SubscribeToTask",
        "tasks/pushNotificationConfig/create",
        "tasks/pushNotificationConfig/set",
        "tasks/pushNotification/set",
        "tasks/pushNotificationConfig/get",
        "tasks/pushNotificationConfig/list",
        "tasks/pushNotificationConfig/delete",
        "CreateTaskPushNotificationConfig",
        "SetTaskPushNotificationConfig",
        "GetTaskPushNotificationConfig",
        "ListTaskPushNotificationConfigs",
        "DeleteTaskPushNotificationConfig",
    }
)


class PeerTier(str, Enum):
    STRANGER = "stranger"
    ACQUAINTANCE = "acquaintance"
    TRUSTED = "trusted"


_TIER_RANK = {
    PeerTier.STRANGER: 0,
    PeerTier.ACQUAINTANCE: 1,
    PeerTier.TRUSTED: 2,
}

# Process-local promotions (e.g. after HOLA verify this session).
_session_promotions: dict[str, PeerTier] = {}
_session_lock = threading.Lock()


def _startup_env(name: str) -> str:
    if _profile_scoped():
        from agent.secret_scope import get_secret

        return (get_secret(name) or "").strip()
    return os.getenv(name, "").strip()


def _parse_tier(raw: str) -> Optional[PeerTier]:
    key = (raw or "").strip().lower()
    if key in {"stranger", "s"}:
        return PeerTier.STRANGER
    if key in {"acquaintance", "acq", "a"}:
        return PeerTier.ACQUAINTANCE
    if key in {"trusted", "trust", "t"}:
        return PeerTier.TRUSTED
    return None


def _parse_peer_tiers_env(raw: str) -> dict[str, PeerTier]:
    """Parse ``A2A_PEER_TIERS`` as ``id:tier,id=tier`` (comma-separated)."""
    out: dict[str, PeerTier] = {}
    for part in (raw or "").split(","):
        part = part.strip()
        if not part:
            continue
        if ":" in part:
            ident, _, tier_s = part.partition(":")
        elif "=" in part:
            ident, _, tier_s = part.partition("=")
        else:
            continue
        ident = ident.strip()
        tier = _parse_tier(tier_s)
        if ident and tier:
            out[ident] = tier
    return out


def fold_trusted_peers_alias(
    tiers: dict[str, PeerTier], trusted_peers
) -> dict[str, PeerTier]:
    """Deprecated A2A_TRUSTED_PEERS maps to the trusted tier and does not gate conversation."""
    out = dict(tiers)
    for peer in trusted_peers or ():
        ident = str(peer).strip()
        if ident:
            out.setdefault(ident, PeerTier.TRUSTED)
    return out


def promote_peer(identity: str, tier: PeerTier = PeerTier.ACQUAINTANCE) -> None:
    """Session-scoped promotion (e.g. after a successful HOLA verify)."""
    ident = (identity or "").strip()
    if not ident:
        return
    with _session_lock:
        current = _session_promotions.get(ident)
        if current is None or _TIER_RANK[tier] > _TIER_RANK[current]:
            _session_promotions[ident] = tier


def clear_session_promotions() -> None:
    with _session_lock:
        _session_promotions.clear()


def _resolve_passport_identity() -> tuple[str, str]:
    """Audience/issuer from RoditClient via sidecar (OpenClaw getConfigOwnRodit).

    IDENTYCLAW_JWT_AUDIENCE / IDENTYCLAW_JWT_ISSUER are legacy overrides only
    when the sidecar cannot load the local passport.
    """
    audience = ""
    issuer = ""
    try:
        from . import sidecar_client

        passport = sidecar_client.own_passport()
        if passport.get("owner_id"):
            audience = str(passport["owner_id"]).strip()
        if passport.get("issuer"):
            issuer = str(passport["issuer"]).strip().rstrip("/")
    except Exception:
        logger.warning(
            "IdentyClaw A2A: could not load own passport from auth sidecar; "
            "falling back to IDENTYCLAW_JWT_* env if set",
            exc_info=True,
        )

    if not audience:
        audience = _startup_env("IDENTYCLAW_JWT_AUDIENCE")
    if not issuer:
        issuer = (
            _startup_env("IDENTYCLAW_JWT_ISSUER")
            or _startup_env("A2A_PUBLIC_URL")
        ).rstrip("/")
    return audience, issuer


@dataclass(frozen=True)
class PassportA2ASecurityContext:
    """Passport JWT authn-open; elevated actions gated by peer tier."""

    jwt_audience: str
    jwt_issuer: str
    bearer_token: str
    peer_tokens: tuple[tuple[str, str], ...]
    trusted_peers: frozenset[str]
    peer_tiers: dict[str, PeerTier]
    allow_all_users: bool
    requested_host: str
    push_secret: str
    # Mirrored from stock A2ASecurityContext — adapter.connect() reads it.
    unusable_peer_tokens: bool = False
    # A2A_ALLOWED_USERS honoured as an additional allowlist (was declared at
    # registration but never checked — delta review 2026-12-15, item 5).
    allowed_users: frozenset[str] = frozenset()

    @classmethod
    def capture(cls) -> "PassportA2ASecurityContext":
        from plugins.platforms.a2a.security import A2ASecurityContext

        base = A2ASecurityContext.capture()
        audience, issuer = _resolve_passport_identity()
        tiers = fold_trusted_peers_alias(
            _parse_peer_tiers_env(_startup_env("A2A_PEER_TIERS")),
            base.trusted_peers,
        )
        return cls(
            jwt_audience=audience,
            jwt_issuer=issuer,
            bearer_token=base.bearer_token,
            peer_tokens=base.peer_tokens,
            trusted_peers=base.trusted_peers,
            peer_tiers=tiers,
            allow_all_users=base.allow_all_users,
            requested_host=base.requested_host,
            push_secret=base.push_secret,
            unusable_peer_tokens=base.unusable_peer_tokens,
            allowed_users=frozenset(
                u.strip() for u in _startup_env("A2A_ALLOWED_USERS").split(",") if u.strip()
            ),
        )

    def passport_mode(self) -> bool:
        return bool(self.jwt_audience)

    def localhost_only(self) -> bool:
        if self.passport_mode():
            return False
        return not (self.bearer_token or self.peer_tokens or self.unusable_peer_tokens)

    def owner_key(self, identity: str) -> str:
        """Who owns tasks/contexts for ``identity`` (stock A2A adapter duck-type).

        Named ``A2A_PEER_TOKENS`` peers and Passport JWT identities each own their
        own pool. Shared-bearer / localhost ``ip:*`` callers share the empty pool
        (same as stock ``A2ASecurityContext.owner_key``).
        """
        ident = (identity or "").strip()
        if not ident:
            return ""
        if any(ident == name for _token, name in self.peer_tokens):
            return ident
        if self.passport_mode() and not ident.startswith("ip:"):
            return ident
        return ""

    def resolve_bind_host(self) -> str:
        if self.requested_host in {"127.0.0.1", "localhost", "::1"}:
            return self.requested_host
        if self.localhost_only():
            logger.warning(
                "IdentyClaw A2A: A2A_HOST=%s ignored — Passport owner_id unavailable "
                "(start auth sidecar with NEAR_CREDENTIALS_FILE_PATH) or set "
                "A2A_PEER_TOKENS / A2A_BEARER_TOKEN; binding 127.0.0.1.",
                self.requested_host,
            )
            return "127.0.0.1"
        return self.requested_host

    def authenticate(self, auth_header: Optional[str], client_ip: str = "") -> Optional[str]:
        if self.localhost_only():
            return f"ip:{client_ip or 'local'}"
        parts = (auth_header or "").split(None, 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            return None
        presented = parts[1].strip()
        if not presented:
            return None

        if self.passport_mode():
            try:
                from . import sidecar_client

                # Sidecar resolves aud from RoditClient.getConfigOwnRodit(); do not
                # re-pass a stale IDENTYCLAW_JWT_AUDIENCE override.
                result = sidecar_client.validate_jwt(presented)
                if result.get("valid") and result.get("identity"):
                    return str(result["identity"])
                if result.get("valid") and result.get("token_id"):
                    return str(result["token_id"])
            except Exception:
                # Fall through to static peer/bearer tokens; a non-JWT
                # Authorization header must not fail closed before that.
                logger.warning("IdentyClaw A2A: JWT validation via sidecar failed", exc_info=True)

        for token, name in self.peer_tokens:
            if hmac.compare_digest(presented, token):
                return name
        if self.bearer_token and hmac.compare_digest(presented, self.bearer_token):
            return f"ip:{client_ip or 'unknown'}"
        return None

    def peer_tier(self, identity: str) -> PeerTier:
        """Resolve authorization tier for an authenticated identity."""
        if self.allow_all_users:
            return PeerTier.TRUSTED
        ident = (identity or "").strip()
        with _session_lock:
            promoted = _session_promotions.get(ident)
        configured = self.peer_tiers.get(ident)
        best = PeerTier.STRANGER
        for candidate in (configured, promoted):
            if candidate is not None and _TIER_RANK[candidate] > _TIER_RANK[best]:
                best = candidate
        # Legacy: listed only in trusted_peers (also folded into peer_tiers at capture).
        if ident in self.trusted_peers and _TIER_RANK[PeerTier.TRUSTED] > _TIER_RANK[best]:
            best = PeerTier.TRUSTED
        return best

    def is_trusted_peer(self, identity: str) -> bool:
        """Agent-turn gate: identity ≠ permission — strangers get NO turns.

        A Passport verifies who the peer is, not that the owner granted them
        tools. Turn access is owner opt-in: ``A2A_PEER_TIERS=<id>:trusted``
        (legacy ``A2A_TRUSTED_PEERS`` folds into the same map). When set,
        ``A2A_ALLOWED_USERS`` is honoured as an additional allowlist — listed
        peers still need the trusted tier for turns
        (delta review 2026-12-15, item 5).
        """
        ident = (identity or "").strip()
        if self.allowed_users and ident not in self.allowed_users:
            return False
        if self.allow_all_users:
            return True
        if self.passport_mode():
            return self.peer_tier(ident) == PeerTier.TRUSTED
        if not self.trusted_peers:
            return False
        return ident in self.trusted_peers

    def allows_method(self, identity: str, method: str) -> bool:
        """Authz: strangers keep discovery + peer-scoped reads; turns are trusted-only."""
        method = (method or "").strip()
        if not method:
            return False
        ident = (identity or "").strip()
        if self.allowed_users and ident not in self.allowed_users:
            return False
        tier = self.peer_tier(ident)
        if method in _TURN_METHODS or method in _TRUSTED_ONLY_METHODS:
            return _TIER_RANK[tier] >= _TIER_RANK[PeerTier.TRUSTED]
        if method in _STRANGER_METHODS:
            return True
        # Unknown methods: acquaintance+ (read-ish default); strangers refused.
        return _TIER_RANK[tier] >= _TIER_RANK[PeerTier.ACQUAINTANCE]

    def must_peer_scope_tasks(self, identity: str, method: str) -> bool:
        """True when task get/list results must be limited to the caller's peer."""
        method = (method or "").strip()
        if method not in _PEER_SCOPED_METHODS:
            return False
        return self.peer_tier(identity) == PeerTier.STRANGER
