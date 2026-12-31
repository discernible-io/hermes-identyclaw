"""Agent Card Passport binding and untrusted-peer refusal logging."""

from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path
from unittest import mock

# Stub Hermes gateway / core A2A seams before importing adapter.py
_shared = types.ModuleType("gateway.platforms._shared")
_shared.profile_scoped = lambda: False  # type: ignore[attr-defined]
sys.modules.setdefault("gateway", types.ModuleType("gateway"))
sys.modules.setdefault("gateway.platforms", types.ModuleType("gateway.platforms"))
sys.modules["gateway.platforms._shared"] = _shared

_gateway_config = types.ModuleType("gateway.config")


class _Platform:
    def __init__(self, name):
        self.name = name


_gateway_config.Platform = _Platform
sys.modules["gateway.config"] = _gateway_config

_protocol = types.ModuleType("plugins.platforms.a2a.protocol")
_protocol.ERR_UNAUTHORIZED = -32050
_protocol.ERR_RATE_LIMITED = -32051
_protocol.ERR_UNTRUSTED_PEER = -32052
_protocol.ERR_PARSE = -32700
_protocol.ERR_INVALID_PARAMS = -32602
_protocol.ERR_METHOD_NOT_FOUND = -32601
_protocol.ERR_TASK_NOT_FOUND = -32001

_core_adapter = types.ModuleType("plugins.platforms.a2a.adapter")


class _A2AAdapter:
    def __init__(self, config=None, **kwargs):
        self.config = config

    def _build_card(self, public_url=None, agent=None):
        return {"name": "stub-agent", "extensions": {}}


class _A2ARequestHandler:
    pass


_core_adapter.A2AAdapter = _A2AAdapter
_core_adapter.A2ARequestHandler = _A2ARequestHandler
_core_adapter._MAX_BODY = 1_048_576
_core_adapter._METHODS = {}
_core_adapter._daemon_thread = lambda *a, **k: None

_core_security = types.ModuleType("plugins.platforms.a2a.security")
_core_security.browser_post_refusal = lambda headers: None

_a2a_pkg = types.ModuleType("plugins.platforms.a2a")
_a2a_pkg.protocol = _protocol
_a2a_pkg.security = _core_security
_a2a_pkg.adapter = _core_adapter

sys.modules.setdefault("plugins", types.ModuleType("plugins"))
sys.modules.setdefault("plugins.platforms", types.ModuleType("plugins.platforms"))
sys.modules["plugins.platforms.a2a"] = _a2a_pkg
sys.modules["plugins.platforms.a2a.protocol"] = _protocol
sys.modules["plugins.platforms.a2a.adapter"] = _core_adapter
sys.modules["plugins.platforms.a2a.security"] = _core_security

_pkg_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_pkg_root))

from a2a import adapter as ad  # noqa: E402
from a2a.security import PassportA2ASecurityContext  # noqa: E402


def _ctx() -> PassportA2ASecurityContext:
    return PassportA2ASecurityContext(
        jwt_audience="owner",
        jwt_issuer="https://api.identyclaw.com",
        bearer_token="",
        peer_tokens=(),
        trusted_peers=frozenset(),
        peer_tiers={},
        allow_all_users=False,
        requested_host="127.0.0.1",
        push_secret="",
        allowed_users=frozenset(),
    )


class PassportCardBindingTests(unittest.TestCase):
    def test_build_card_publishes_passport_token_id(self):
        inst = ad.IdentyClawA2AAdapter.__new__(ad.IdentyClawA2AAdapter)
        inst._security_context = _ctx()
        with mock.patch(
            "a2a.sidecar_client.own_passport", return_value={"token_id": "bdcfcdsksjbf"}
        ):
            card = inst._build_card()
        ident = card["extensions"]["identyclaw"]
        self.assertEqual(ident["passport_token_id"], "bdcfcdsksjbf")
        self.assertEqual(ident["auth"], "passport-jwt")

    def test_build_card_omits_token_id_when_sidecar_unavailable(self):
        inst = ad.IdentyClawA2AAdapter.__new__(ad.IdentyClawA2AAdapter)
        inst._security_context = _ctx()
        with mock.patch(
            "a2a.sidecar_client.own_passport", side_effect=RuntimeError("sidecar down")
        ):
            with self.assertLogs(ad.logger, level="WARNING"):
                card = inst._build_card()
        ident = card["extensions"]["identyclaw"]
        self.assertNotIn("passport_token_id", ident)


class UntrustedPeerLogTests(unittest.TestCase):
    def test_log_names_peer_and_method(self):
        with self.assertLogs(ad.logger, level="WARNING") as captured:
            ad.log_untrusted_peer_refusal("cdcdskbksdbf", "message/send")
        joined = "\n".join(captured.output)
        self.assertIn("ERR_UNTRUSTED_PEER", joined)
        self.assertIn("cdcdskbksdbf", joined)
        self.assertIn("message/send", joined)


if __name__ == "__main__":
    unittest.main()
