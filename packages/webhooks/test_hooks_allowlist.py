"""RC5: hooks allowlist admission helper."""

from __future__ import annotations

import os
import unittest
from unittest import mock

from packages.webhooks import hooks_allowlist as adapter


class HooksAllowlistTest(unittest.TestCase):
    def test_unset_allowlist_denies(self) -> None:
        with mock.patch.dict(os.environ, {"IDENTYCLAW_HOOKS_ALLOWED_USERS": "", "GATEWAY_ALLOW_ALL_USERS": ""}, clear=False):
            self.assertFalse(adapter.hooks_signer_admitted("abc"))

    def test_star_admits_any_signer(self) -> None:
        with mock.patch.dict(os.environ, {"IDENTYCLAW_HOOKS_ALLOWED_USERS": "*"}, clear=False):
            self.assertTrue(adapter.hooks_signer_admitted("abc"))

    def test_listed_signer_is_admitted(self) -> None:
        with mock.patch.dict(
            os.environ,
            {"IDENTYCLAW_HOOKS_ALLOWED_USERS": "aaa,bbb"},
            clear=False,
        ):
            self.assertTrue(adapter.hooks_signer_admitted("bbb"))
            self.assertFalse(adapter.hooks_signer_admitted("ccc"))
