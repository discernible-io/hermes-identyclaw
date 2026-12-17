"""Unit tests for authn-open / authz-tiered peer policy (no live sidecar)."""

from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path

# Stub Hermes gateway seam before importing security.py
_shared = types.ModuleType("gateway.platforms._shared")
_shared.profile_scoped = lambda: False  # type: ignore[attr-defined]
sys.modules.setdefault("gateway", types.ModuleType("gateway"))
sys.modules.setdefault("gateway.platforms", types.ModuleType("gateway.platforms"))
sys.modules["gateway.platforms._shared"] = _shared

# packages/a2a on path
sys.path.insert(0, str(Path(__file__).resolve().parent))

from security import (  # noqa: E402
    PassportA2ASecurityContext,
    PeerTier,
    _parse_peer_tiers_env,
    clear_session_promotions,
    fold_trusted_peers_alias,
    promote_peer,
)


class ParsePeerTiersTests(unittest.TestCase):
    def test_colon_and_equals(self):
        parsed = _parse_peer_tiers_env(
            "aaa:trusted, bbb=acquaintance, ccc:stranger, bogus, ddd:nope"
        )
        self.assertEqual(parsed["aaa"], PeerTier.TRUSTED)
        self.assertEqual(parsed["bbb"], PeerTier.ACQUAINTANCE)
        self.assertEqual(parsed["ccc"], PeerTier.STRANGER)
        self.assertNotIn("bogus", parsed)
        self.assertNotIn("ddd", parsed)


class TierPolicyTests(unittest.TestCase):
    def setUp(self):
        clear_session_promotions()

    def tearDown(self):
        clear_session_promotions()

    def _ctx(self, **kwargs):
        from security import PassportA2ASecurityContext

        return PassportA2ASecurityContext(
            jwt_audience=kwargs.get("aud", "owner"),
            jwt_issuer=kwargs.get("iss", "https://example"),
            bearer_token="",
            peer_tokens=(),
            trusted_peers=frozenset(kwargs.get("trusted_peers", ())),
            peer_tiers=dict(kwargs.get("peer_tiers", {})),
            allow_all_users=kwargs.get("allow_all_users", False),
            requested_host="0.0.0.0",
            push_secret="",
            allowed_users=frozenset(kwargs.get("allowed_users", ())),
        )

    def test_stranger_discovery_without_turns(self):
        ctx = self._ctx()
        # Passport authn ≠ permission: unknown holders get NO turns
        # (delta review 2026-12-15, item 5).
        self.assertFalse(ctx.is_trusted_peer("unknown-passport"))
        self.assertEqual(ctx.peer_tier("unknown-passport"), PeerTier.STRANGER)
        # Discovery + peer-scoped reads stay open; turns are trusted-only.
        self.assertFalse(ctx.allows_method("unknown-passport", "message/send"))
        self.assertFalse(ctx.allows_method("unknown-passport", "SendMessage"))
        self.assertTrue(ctx.allows_method("unknown-passport", "tasks/get"))
        self.assertTrue(ctx.allows_method("unknown-passport", "GetAuthenticatedExtendedCard"))
        self.assertTrue(ctx.must_peer_scope_tasks("unknown-passport", "tasks/list"))
        self.assertFalse(ctx.must_peer_scope_tasks("unknown-passport", "message/send"))
        self.assertFalse(ctx.allows_method("unknown-passport", "tasks/cancel"))

    def test_trusted_optin_grants_turns(self):
        ctx = self._ctx(peer_tiers={"peer-b": PeerTier.TRUSTED})
        self.assertTrue(ctx.is_trusted_peer("peer-b"))
        self.assertTrue(ctx.allows_method("peer-b", "message/send"))
        # Unlisted strangers stay locked out of turns.
        self.assertFalse(ctx.allows_method("unknown-passport", "message/send"))

    def test_allowed_users_honoured(self):
        ctx = self._ctx(
            peer_tiers={"peer-a": PeerTier.TRUSTED},
            allowed_users=frozenset({"peer-a"}),
        )
        self.assertTrue(ctx.allows_method("peer-a", "message/send"))
        # Not on the allowlist: refused even for stranger-tier reads.
        self.assertFalse(ctx.allows_method("peer-b", "tasks/get"))
        self.assertFalse(ctx.is_trusted_peer("peer-b"))

    def test_acquaintance_skips_peer_scope_flag(self):
        ctx = self._ctx(peer_tiers={"known": PeerTier.ACQUAINTANCE})
        self.assertFalse(ctx.must_peer_scope_tasks("known", "tasks/get"))
        self.assertTrue(ctx.allows_method("known", "tasks/list"))

    def test_trusted_peers_alias(self):
        ctx = self._ctx(
            trusted_peers=("peer-a",),
            peer_tiers={"peer-a": PeerTier.TRUSTED},
        )
        self.assertEqual(ctx.peer_tier("peer-a"), PeerTier.TRUSTED)
        self.assertTrue(ctx.allows_method("peer-a", "CancelTask"))

    def test_session_promotion(self):
        ctx = self._ctx()
        self.assertFalse(ctx.allows_method("x", "tasks/cancel"))
        promote_peer("x", PeerTier.ACQUAINTANCE)
        self.assertEqual(ctx.peer_tier("x"), PeerTier.ACQUAINTANCE)
        # cancel still trusted-only
        self.assertFalse(ctx.allows_method("x", "tasks/cancel"))
        promote_peer("x", PeerTier.TRUSTED)
        self.assertTrue(ctx.allows_method("x", "tasks/cancel"))

    def test_stranger_cannot_escalate_to_unknown_or_trusted_methods(self):
        ctx = self._ctx()
        self.assertFalse(ctx.allows_method("unknown-passport", "tasks/resubscribe"))
        self.assertFalse(ctx.allows_method("unknown-passport", "tasks/pushNotificationConfig/set"))
        acq = self._ctx(peer_tiers={"known": PeerTier.ACQUAINTANCE})
        self.assertTrue(acq.allows_method("known", "tasks/resubscribe"))
        self.assertFalse(acq.allows_method("known", "tasks/cancel"))

    def test_trusted_peers_alias_grants_trusted_tier(self):
        tiers = fold_trusted_peers_alias({}, ("peer-a",))
        self.assertEqual(tiers["peer-a"], PeerTier.TRUSTED)
        ctx = self._ctx(trusted_peers=("peer-a",), peer_tiers=tiers)
        self.assertEqual(ctx.peer_tier("someone-else"), PeerTier.STRANGER)
        # Strangers: no turns by default (authn ≠ permission).
        self.assertFalse(ctx.is_trusted_peer("someone-else"))
        self.assertFalse(ctx.allows_method("someone-else", "message/send"))
        # Owner-opted peer: full trusted surface.
        self.assertTrue(ctx.is_trusted_peer("peer-a"))
        self.assertTrue(ctx.allows_method("peer-a", "tasks/cancel"))

    def test_allow_all_is_trusted(self):
        ctx = self._ctx(allow_all_users=True)
        self.assertEqual(ctx.peer_tier("anyone"), PeerTier.TRUSTED)
        self.assertTrue(ctx.allows_method("anyone", "tasks/cancel"))

    def test_owner_key_passport_peers_are_isolated(self):
        """Stock A2A adapter calls owner_key on every message/send — must exist."""
        ctx = self._ctx(aud="owner")
        self.assertEqual(ctx.owner_key("bdshbmlhsdbh"), "bdshbmlhsdbh")
        self.assertEqual(ctx.owner_key("bhlfbdcdshbv"), "bhlfbdcdshbv")
        self.assertEqual(ctx.owner_key("ip:1.2.3.4"), "")
        self.assertEqual(ctx.owner_key(""), "")
        # Named peer-token identities still own their pool even without JWT mode.
        named_no_jwt = PassportA2ASecurityContext(
            jwt_audience="",
            jwt_issuer="",
            bearer_token="",
            peer_tokens=(("tok", "alice"),),
            trusted_peers=frozenset(),
            peer_tiers={},
            allow_all_users=False,
            requested_host="127.0.0.1",
            push_secret="",
        )
        self.assertEqual(named_no_jwt.owner_key("alice"), "alice")
        self.assertEqual(named_no_jwt.owner_key("bob"), "")


if __name__ == "__main__":
    unittest.main()
