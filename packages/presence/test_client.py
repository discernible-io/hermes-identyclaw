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
    def setUp(self):
        self._old = os.environ.get("IDENTYCLAW_PRESENCE_CONTROL_URL")
        os.environ["IDENTYCLAW_PRESENCE_CONTROL_URL"] = "http://127.0.0.1:19999"

    def tearDown(self):
        if self._old is None:
            os.environ.pop("IDENTYCLAW_PRESENCE_CONTROL_URL", None)
        else:
            os.environ["IDENTYCLAW_PRESENCE_CONTROL_URL"] = self._old

    def test_status_get_shape(self):
        captured: dict = {}

        class _Resp:
            status = 200

            def read(self):
                return b'{"occupancy":0}'

            def getcode(self):
                return 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=None):
            captured["method"] = req.get_method()
            captured["url"] = req.full_url
            captured["timeout"] = timeout
            captured["headers"] = dict(req.header_items())
            return _Resp()

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            out = client.call_op("status")
        self.assertTrue(out["ok"])
        self.assertEqual(captured["method"], "GET")
        self.assertEqual(captured["url"], "http://127.0.0.1:19999/status")
        self.assertEqual(out["method"], "GET")
        self.assertEqual(out["path"], "/status")
        self.assertEqual(out["response"].get("occupancy"), 0)

    def test_sends_bearer_when_control_token_set(self):
        captured: dict = {}

        class _Resp:
            status = 200

            def read(self):
                return b'{"ok":true}'

            def getcode(self):
                return 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=None):
            captured["auth"] = req.get_header("Authorization")
            return _Resp()

        old = os.environ.get("IDENTYCLAW_PRESENCE_CONTROL_TOKEN")
        os.environ["IDENTYCLAW_PRESENCE_CONTROL_TOKEN"] = "gate-token"
        try:
            with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
                out = client.call_op("status")
        finally:
            if old is None:
                os.environ.pop("IDENTYCLAW_PRESENCE_CONTROL_TOKEN", None)
            else:
                os.environ["IDENTYCLAW_PRESENCE_CONTROL_TOKEN"] = old
        self.assertTrue(out["ok"])
        self.assertEqual(captured["auth"], "Bearer gate-token")

    def test_start_post_body_shape(self):
        captured: dict = {}

        class _Resp:
            status = 200

            def read(self):
                return b'{"started":true}'

            def getcode(self):
                return 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=None):
            captured["method"] = req.get_method()
            captured["url"] = req.full_url
            captured["body"] = req.data
            return _Resp()

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            out = client.call_op(
                "start",
                body={"proofSource": "agent-hola", "tokenId": "abc"},
            )
        self.assertTrue(out["ok"])
        self.assertEqual(captured["method"], "POST")
        self.assertEqual(captured["url"], "http://127.0.0.1:19999/start")
        body = json.loads(captured["body"].decode("utf-8"))
        self.assertEqual(body["proofSource"], "agent-hola")
        self.assertEqual(body["tokenId"], "abc")

    def test_start_recall_channel_body_from_tool(self):
        captured: dict = {}

        class _Resp:
            status = 200

            def read(self):
                return b'{"started":true}'

            def getcode(self):
                return 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=None):
            captured["body"] = req.data
            return _Resp()

        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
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
        body = json.loads(captured["body"].decode("utf-8"))
        self.assertEqual(body["channel"], "recall")
        self.assertEqual(body["meetingUrl"], "https://meet.google.com/abc-defg-hij")
        self.assertEqual(body["botName"], "Mateo")

    def test_unreachable_returns_clear_error(self):
        def boom(req, timeout=None):
            raise urllib.error.URLError("connection refused")

        with mock.patch("urllib.request.urlopen", side_effect=boom):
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


if __name__ == "__main__":
    unittest.main()
