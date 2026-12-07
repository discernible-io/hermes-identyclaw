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
