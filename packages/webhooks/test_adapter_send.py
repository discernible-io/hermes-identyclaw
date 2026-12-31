"""Hermes calls adapter.send(..., content=...); hooks must accept that contract."""

from __future__ import annotations

import asyncio
import unittest

from packages.webhooks.adapter import IdentyClawHooksAdapter


class HooksAdapterSendTest(unittest.TestCase):
    def test_send_accepts_content_keyword(self) -> None:
        result = asyncio.run(
            IdentyClawHooksAdapter.send(
                object(),
                chat_id="hooks:agent",
                content="reply",
                reply_to=None,
                metadata={"notify": True},
            )
        )
        self.assertTrue(result.success)
        self.assertEqual(result.message_id, "")
