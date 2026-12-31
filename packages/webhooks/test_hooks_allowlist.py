"""Hooks allowlist and allow-all admission helper."""

from __future__ import annotations

import os
import unittest
from unittest import mock

from packages.webhooks import hooks_allowlist as adapter

_CLEAR = {
    "IDENTYCLAW_HOOKS_ALLOWED_USERS": "",
    "IDENTYCLAW_HOOKS_ALLOW_ALL_USERS": "",
    "GATEWAY_ALLOW_ALL_USERS": "",
}


class HooksAllowlistTest(unittest.TestCase):
    def test_unset_allowlist_denies(self) -> None:
        with mock.patch.dict(os.environ, _CLEAR, clear=False):
            self.assertFalse(adapter.hooks_signer_admitted("abc"))

    def test_star_admits_any_signer(self) -> None:
        with mock.patch.dict(os.environ, {"IDENTYCLAW_HOOKS_ALLOWED_USERS": "*"}, clear=False):
            self.assertTrue(adapter.hooks_signer_admitted("abc"))

    def test_listed_signer_is_admitted(self) -> None:
        with mock.patch.dict(
            os.environ,
            {
                "IDENTYCLAW_HOOKS_ALLOWED_USERS": "aaa,bbb",
                "IDENTYCLAW_HOOKS_ALLOW_ALL_USERS": "",
            },
            clear=False,
        ):
            self.assertTrue(adapter.hooks_signer_admitted("bbb"))
            self.assertFalse(adapter.hooks_signer_admitted("ccc"))

    def test_allow_all_admits_unlisted_signer(self) -> None:
        with mock.patch.dict(
            os.environ,
            {**_CLEAR, "IDENTYCLAW_HOOKS_ALLOW_ALL_USERS": "true"},
            clear=False,
        ):
            self.assertTrue(adapter.hooks_signer_admitted("unlisted"))

    def test_allow_all_overrides_restricted_allowlist(self) -> None:
        with mock.patch.dict(
            os.environ,
            {
                "IDENTYCLAW_HOOKS_ALLOWED_USERS": "aaa,bbb",
                "IDENTYCLAW_HOOKS_ALLOW_ALL_USERS": "true",
                "GATEWAY_ALLOW_ALL_USERS": "",
            },
            clear=False,
        ):
            self.assertTrue(adapter.hooks_signer_admitted("ccc"))

    def test_allow_all_on_does_not_admit(self) -> None:
        with mock.patch.dict(
            os.environ,
            {**_CLEAR, "IDENTYCLAW_HOOKS_ALLOW_ALL_USERS": "on"},
            clear=False,
        ):
            self.assertFalse(adapter.hooks_signer_admitted("abc"))
