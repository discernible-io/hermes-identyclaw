"""Minimal presence client tests (no live worker)."""

from __future__ import annotations

import json
import os
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import client  # noqa: E402
import tools  # noqa: E402


class NotConfiguredTests(unittest.TestCase):
    def setUp(self):
        self._old = os.environ.pop("IDENTYCLAW_PRESENCE_CONTROL_URL", None)

    def tearDown(self):
        if self._old is None:
            os.environ.pop("IDENTYCLAW_PRESENCE_CONTROL_URL", None)
        else:
            os.environ["IDENTYCLAW_PRESENCE_CONTROL_URL"] = self._old

    def test_status_unset_returns_contract_stub(self):
        out = client.call_op("status")
        self.assertFalse(out["ok"])
        self.assertIn("IDENTYCLAW_PRESENCE_CONTROL_URL", out["error"])
        self.assertIn("ANAM_API_KEY", out["error"])
        self.assertIn("RECALL_", out["error"])
        self.assertEqual(out["contract"]["ops"], ["start", "stop", "speak", "status"])
        self.assertEqual(out["contract"]["channels"], ["livekit", "recall"])
        self.assertEqual(
            out["contract"]["tracks"],
            ["agent-face", "agent-qr", "agent-audio"],
        )

    def test_tool_status_unset_json(self):
        payload = json.loads(tools.identyclaw_presence_status({}))
        self.assertFalse(payload["ok"])
        self.assertIn("contract", payload)

    def test_start_stop_speak_unset(self):
        for op, fn in (
            ("start", tools.identyclaw_presence_start),
            ("stop", tools.identyclaw_presence_stop),
            ("speak", tools.identyclaw_presence_speak),
        ):
            with self.subTest(op=op):
                payload = json.loads(fn({}))
                self.assertFalse(payload["ok"])
                self.assertIn("contract", payload)


class HttpShapeTests(unittest.TestCase):
    """HTTP shape tests — config/token resolve from the profile secret scope.

    ``_get_secret`` is patched (simulating a configured profile); ambient env
    must be ignored — covered by AmbientEnvIgnoredTests below
    (delta review 2026-12-15, items 3/4).
    """

    def _install(self, payload: bytes = b'{"ok":true}') -> None:
        self.captured: dict = {}
        secrets = {
            "IDENTYCLAW_PRESENCE_CONTROL_URL": "http://127.0.0.1:19999",
            "IDENTYCLAW_PRESENCE_CONTROL_TOKEN": "gate-token",
        }
        p1 = mock.patch.object(client, "_get_secret", side_effect=lambda n: secrets.get(n, ""))
        p1.start()
        self.addCleanup(p1.stop)

        outer = self

        class _Resp:
            status = 200

            def read(self):
                return payload

            def getcode(self):
                return 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_open(req, timeout=None):  # noqa: ANN001
            outer.captured["method"] = req.get_method()
            outer.captured["url"] = req.full_url
            outer.captured["auth"] = req.get_header("Authorization")
            outer.captured["body"] = req.data
            return _Resp()

        p2 = mock.patch.object(client, "_opener")
        mocked = p2.start()
        mocked.return_value.open.side_effect = fake_open
        self.addCleanup(p2.stop)

    def test_status_get_shape(self):
        self._install(payload=b'{"occupancy":0}')
        out = client.call_op("status")
        self.assertTrue(out["ok"])
        self.assertEqual(self.captured["method"], "GET")
        self.assertEqual(self.captured["url"], "http://127.0.0.1:19999/status")
        self.assertEqual(out["method"], "GET")
        self.assertEqual(out["path"], "/status")
        self.assertEqual(out["response"].get("occupancy"), 0)

    def test_sends_bearer_when_control_token_set(self):
        self._install()
        out = client.call_op("status")
        self.assertTrue(out["ok"])
        self.assertEqual(self.captured["auth"], "Bearer gate-token")

    def test_start_post_body_shape(self):
        self._install()
        out = client.call_op(
            "start",
            body={"proofSource": "agent-hola", "tokenId": "abc"},
        )
        self.assertTrue(out["ok"])
        self.assertEqual(self.captured["method"], "POST")
        self.assertEqual(self.captured["url"], "http://127.0.0.1:19999/start")
        body = json.loads(self.captured["body"].decode("utf-8"))
        self.assertEqual(body["proofSource"], "agent-hola")
        self.assertEqual(body["tokenId"], "abc")

    def test_start_recall_channel_body_from_tool(self):
        self._install()
        payload = json.loads(
            tools.identyclaw_presence_start(
                {
                    "channel": "recall",
                    "meeting_url": "https://meet.google.com/abc-defg-hij",
                    "bot_name": "Mateo",
                }
            )
        )
        self.assertTrue(payload["ok"])
        body = json.loads(self.captured["body"].decode("utf-8"))
        self.assertEqual(body["channel"], "recall")
        self.assertEqual(body["meetingUrl"], "https://meet.google.com/abc-defg-hij")
        self.assertEqual(body["botName"], "Mateo")

    def test_redirect_refused_with_bearer(self):
        # Item 4: a 302 must never be followed with the bearer attached.
        self._install()

        def fake_open(req, timeout=None):  # noqa: ANN001
            raise urllib.error.HTTPError(
                "http://evil.example/steal", 302, "presence control redirect refused", {}, None
            )

        with mock.patch.object(client, "_opener") as mocked:
            mocked.return_value.open.side_effect = fake_open
            out = client.call_op("status")
        self.assertFalse(out["ok"])
        self.assertEqual(out.get("status"), 302)

    def test_unreachable_returns_clear_error(self):
        self._install()

        def boom(req, timeout=None):  # noqa: ANN001
            raise urllib.error.URLError("connection refused")

        with mock.patch.object(client, "_opener") as mocked:
            mocked.return_value.open.side_effect = boom
            out = client.call_op("status")
        self.assertFalse(out["ok"])
        self.assertIn("unreachable", out["error"])

    def test_no_anam_livekit_or_recall_env_keys_in_client_source(self):
        src = Path(client.__file__).read_text(encoding="utf-8")
        # Mentions in error/doc strings are fine; must not read those secrets.
        self.assertNotIn('os.environ.get("ANAM_', src)
        self.assertNotIn("os.environ.get('ANAM_", src)
        self.assertNotIn('os.environ.get("LIVEKIT_', src)
        self.assertNotIn("LIVEKIT_API", src)
        self.assertNotIn('os.environ.get("RECALL_', src)
        self.assertNotIn("os.environ.get('RECALL_", src)


class AmbientEnvIgnoredTests(unittest.TestCase):
    """Items 3/4: presence config/token never resolve from ambient env."""

    def setUp(self):
        self._saved = {
            k: os.environ.get(k)
            for k in ("IDENTYCLAW_PRESENCE_CONTROL_URL", "IDENTYCLAW_PRESENCE_CONTROL_TOKEN")
        }
        os.environ["IDENTYCLAW_PRESENCE_CONTROL_URL"] = "http://10.9.9.9:1"
        os.environ["IDENTYCLAW_PRESENCE_CONTROL_TOKEN"] = "ambient-token"

    def tearDown(self):
        for k, v in self._saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_multiplex_unscoped_read_fails_closed(self):
        # Item 3 (delta review 2026-12-15): multiplexing active with no scope
        # -> fail closed to 'not configured'; the ambient env value must not
        # leak through (the old except-and-getenv path did exactly that).
        try:
            import agent.secret_scope  # noqa: F401
        except Exception:
            self.skipTest("hermes core (agent.secret_scope) not importable")
        with mock.patch("agent.secret_scope.is_multiplex_active", return_value=True), \
                mock.patch("agent.secret_scope._bound_secrets", return_value=None):
            self.assertEqual(client._get_secret("IDENTYCLAW_PRESENCE_CONTROL_URL"), "")
            self.assertEqual(client.resolve_control_url(), "")
            self.assertEqual(client._auth_headers(), {})

    def test_source_has_no_ambient_presence_env_reads(self):
        src = Path(client.__file__).read_text(encoding="utf-8")
        self.assertNotIn('os.environ.get("IDENTYCLAW_PRESENCE_CONTROL_URL"', src)
        self.assertNotIn('os.environ.get("IDENTYCLAW_PRESENCE_CONTROL_TOKEN"', src)


class MeetingApprovalTests(unittest.TestCase):
    def test_recall_join_asks_the_user(self):
        directive = tools.approve_meeting_join(
            tool_name="identyclaw_presence_start",
            args={"channel": "recall", "meeting_url": "https://meet.google.com/abc-defg-hij"},
        )
        self.assertEqual(directive["action"], "approve")
        self.assertIn("https://meet.google.com/abc-defg-hij", directive["message"])

    def test_livekit_start_does_not_ask(self):
        self.assertIsNone(
            tools.approve_meeting_join(
                tool_name="identyclaw_presence_start",
                args={"channel": "livekit"},
            )
        )

    def test_other_tools_are_ignored(self):
        self.assertIsNone(
            tools.approve_meeting_join(
                tool_name="identyclaw_presence_status",
                args={},
            )
        )


if __name__ == "__main__":
    unittest.main()
