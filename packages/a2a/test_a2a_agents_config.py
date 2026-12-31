"""Reject flat-string a2a_agents entries with an explicit nested-object error."""

from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path
from unittest import mock

_protocol = types.ModuleType("plugins.platforms.a2a.protocol")
_protocol.ROLE_USER = "user"
_protocol.STATE_INPUT_REQUIRED = "TASK_STATE_INPUT_REQUIRED"
_protocol.new_context_id = lambda: "ctx-fixed"
_protocol.new_task_id = lambda: "task-fixed"
_protocol.text_message = lambda role, text, context_id="": {
    "role": role,
    "parts": [{"text": text}],
    "messageId": "msgid-original",
}
_protocol.unwrap_send_message_response = lambda result: result
_protocol.persist_message = lambda *a, **k: None
_protocol.extract_text = lambda m: ""

_security = types.ModuleType("plugins.platforms.a2a.security")
_security.redact_outbound = lambda m: m
_security.audit = lambda *a, **k: None

_tools = types.ModuleType("plugins.platforms.a2a.tools")
_tools._DEFAULT_TIMEOUT = 120
_tools._ORCHESTRATE_MAX_WORKERS = 4
_tools._a2a_tools_available = lambda: True
_tools._configured_peers = lambda: {}
_tools._fetch_card = lambda *a, **k: None
_tools._http_post_json = lambda *a, **k: {}
_tools._match_peers_by_capability = lambda *_: []
_tools._peer_from_entry = lambda entry, **k: {**dict(entry), **k}
_tools._reply_text_from_result = lambda result: (
    result.get("text") if isinstance(result, dict) else str(result)
)
_tools._rpc_url = lambda base, card: (base or "").rstrip("/") + "/rpc"
_tools.a2a_discover = lambda *a, **k: ""
_tools.a2a_history = lambda *a, **k: ""
_tools.a2a_list = lambda *a, **k: "listed"

_a2a_pkg = types.ModuleType("plugins.platforms.a2a")
_a2a_pkg.protocol = _protocol
_a2a_pkg.security = _security

sys.modules.setdefault("plugins", types.ModuleType("plugins"))
sys.modules.setdefault("plugins.platforms", types.ModuleType("plugins.platforms"))
sys.modules["plugins.platforms.a2a"] = _a2a_pkg
sys.modules["plugins.platforms.a2a.protocol"] = _protocol
sys.modules["plugins.platforms.a2a.security"] = _security
sys.modules["plugins.platforms.a2a.tools"] = _tools

sys.path.insert(0, str(Path(__file__).resolve().parent))

import outbound_tools as ot  # noqa: E402


class A2AAgentsConfigTests(unittest.TestCase):
    def test_flat_string_entry_is_rejected(self):
        err = ot.a2a_agents_entry_error("alba", "https://alba.example")
        self.assertIsNotNone(err)
        self.assertIn("flat URL string", err)
        self.assertIn("url: https://alba.example", err)
        self.assertNotIn("name → url", err)

    def test_nested_object_entry_is_accepted(self):
        self.assertIsNone(
            ot.a2a_agents_entry_error("alba", {"url": "https://alba.example"})
        )

    def test_call_returns_explicit_error_for_flat_string(self):
        with mock.patch.object(
            ot, "_configured_peers", return_value={"alba": "https://alba.example"}
        ):
            out = ot.identyclaw_a2a_call({"agent": "alba", "message": "ping"})
        self.assertIn("flat URL string", out)
        self.assertIn("nested object", out)

    def test_unknown_agent_hint_requires_nested_url(self):
        with mock.patch.object(ot, "_configured_peers", return_value={}):
            out = ot.identyclaw_a2a_call({"agent": "alba", "message": "ping"})
        self.assertIn("unknown agent 'alba'", out)
        self.assertIn("a2a_agents.alba.url", out)
        self.assertNotIn("(name → url)", out)

    def test_list_rejects_flat_string_before_core_list(self):
        with mock.patch.object(
            ot, "_configured_peers", return_value={"alba": "https://alba.example"}
        ):
            out = ot.identyclaw_a2a_list({})
        self.assertIn("flat URL string", out)

    def test_nested_list_reaches_core(self):
        with mock.patch.object(
            ot,
            "_configured_peers",
            return_value={"alba": {"url": "https://alba.example"}},
        ):
            out = ot.identyclaw_a2a_list({})
        self.assertEqual(out, "listed")


if __name__ == "__main__":
    unittest.main()
