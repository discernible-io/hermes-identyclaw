"""R6: outbound hook_path allowlist."""

from __future__ import annotations

import json
import unittest
from unittest import mock

from packages.webhooks import outbound_tools


class HookPathAllowlistTest(unittest.TestCase):
    def test_rejects_unknown_path(self) -> None:
        out = outbound_tools.send_rodit_webhook(
            {"url": "https://peer.example.com", "hook_path": "hooks/admin", "text": "hi"}
        )
        self.assertIn("must be 'hooks/wake' or 'hooks/agent'", out)

    def test_strips_leading_slash_and_accepts_agent(self) -> None:
        with mock.patch.object(
            outbound_tools,
            "assert_safe_https_url",
            return_value="https://peer.example.com",
        ):
            with mock.patch(
                "packages.webhooks.sidecar_client.send_webhook",
                return_value={"ok": True, "url": "https://peer.example.com/hooks/agent"},
            ) as send:
                out = outbound_tools.send_rodit_webhook(
                    {
                        "url": "https://peer.example.com",
                        "hook_path": "/hooks/agent",
                        "text": "hi",
                    }
                )
        payload = json.loads(out)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["hook_path"], "hooks/agent")
        send.assert_called_once()
        self.assertEqual(send.call_args.kwargs.get("hook_path"), "hooks/agent")


if __name__ == "__main__":
    unittest.main()


class HookPathFromUrlTest(unittest.TestCase):
    """URL-with-path normalization: caller path honored, never doubled."""

    def test_url_with_hook_path_is_honored_not_doubled(self) -> None:
        with mock.patch.object(
            outbound_tools,
            "assert_safe_https_url",
            return_value="https://peer.example.com:7443/hooks/agent",
        ):
            with mock.patch(
                "packages.webhooks.sidecar_client.send_webhook",
                return_value={"ok": True, "url": "https://peer.example.com:7443/hooks/agent"},
            ) as send:
                out = outbound_tools.send_rodit_webhook(
                    {"url": "https://peer.example.com:7443/hooks/agent", "text": "hi"}
                )
        payload = json.loads(out)
        self.assertTrue(payload["ok"])
        # The doubling regression: base must be the origin, path from the URL.
        self.assertEqual(
            send.call_args.args[0], "https://peer.example.com:7443"
        )
        self.assertEqual(send.call_args.kwargs.get("hook_path"), "hooks/agent")
        self.assertEqual(payload["url"], "https://peer.example.com:7443/hooks/agent")

    def test_explicit_hook_path_wins_over_url_path(self) -> None:
        with mock.patch.object(
            outbound_tools,
            "assert_safe_https_url",
            return_value="https://peer.example.com/hooks/agent",
        ):
            with mock.patch(
                "packages.webhooks.sidecar_client.send_webhook",
                return_value={"ok": True, "url": "https://peer.example.com/hooks/wake"},
            ) as send:
                out = outbound_tools.send_rodit_webhook(
                    {
                        "url": "https://peer.example.com/hooks/agent",
                        "hook_path": "hooks/wake",
                        "text": "hi",
                    }
                )
        payload = json.loads(out)
        self.assertTrue(payload["ok"])
        self.assertEqual(send.call_args.args[0], "https://peer.example.com")
        self.assertEqual(send.call_args.kwargs.get("hook_path"), "hooks/wake")

    def test_plain_base_keeps_default_hook_path(self) -> None:
        with mock.patch.object(
            outbound_tools,
            "assert_safe_https_url",
            return_value="https://peer.example.com",
        ):
            with mock.patch(
                "packages.webhooks.sidecar_client.send_webhook",
                return_value={"ok": True, "url": "https://peer.example.com/hooks/wake"},
            ) as send:
                outbound_tools.send_rodit_webhook(
                    {"url": "https://peer.example.com", "text": "hi"}
                )
        self.assertEqual(send.call_args.kwargs.get("hook_path"), "hooks/wake")


class DistinguishableOutcomeTest(unittest.TestCase):
    """Dead endpoint vs rejecting peer must come out differently."""

    def test_transport_failure_surfaces_cause_code(self) -> None:
        with mock.patch.object(
            outbound_tools,
            "assert_safe_https_url",
            return_value="https://dead.example.com:7443",
        ):
            with mock.patch(
                "packages.webhooks.sidecar_client.send_webhook",
                return_value={
                    "ok": False,
                    "_http_status": 502,
                    "response": {
                        "isValid": False,
                        "error": {
                            "code": "WEBHOOK_SEND_ERROR",
                            "message": "Failed to send webhook: fetch failed",
                            "causeCode": "ENETUNREACH",
                            "causeMessage": "connect ENETUNREACH 178.105.142.231:7443",
                        },
                    },
                },
            ):
                out = outbound_tools.send_rodit_webhook(
                    {"url": "https://dead.example.com:7443", "text": "hi"}
                )
        payload = json.loads(out)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["status"], 502)
        self.assertEqual(payload["code"], "WEBHOOK_SEND_ERROR")
        self.assertEqual(payload["cause_code"], "ENETUNREACH")
        self.assertIn("fetch failed", payload["detail"])

    def test_peer_http_error_mirrors_peer_status(self) -> None:
        with mock.patch.object(
            outbound_tools,
            "assert_safe_https_url",
            return_value="https://live.example.com:8443",
        ):
            with mock.patch(
                "packages.webhooks.sidecar_client.send_webhook",
                return_value={
                    "ok": False,
                    "_http_status": 401,
                    "response": {
                        "isValid": False,
                        "error": {
                            "code": "WEBHOOK_PEER_HTTP_ERROR",
                            "message": "HTTP error! status: 401",
                            "peerStatus": 401,
                            "peerStatusText": "Unauthorized",
                        },
                    },
                },
            ):
                out = outbound_tools.send_rodit_webhook(
                    {"url": "https://live.example.com:8443", "text": "hi"}
                )
        payload = json.loads(out)
        self.assertFalse(payload["ok"])
        # A peer that ANSWERED 401 is a different outcome from no connection.
        self.assertEqual(payload["status"], 401)
        self.assertEqual(payload["peer_status"], 401)
        self.assertEqual(payload["code"], "WEBHOOK_PEER_HTTP_ERROR")
