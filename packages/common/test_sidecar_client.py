"""Unit tests for shared sidecar HTTP client (R4/R5)."""

from __future__ import annotations

import importlib
import os
import unittest
from unittest import mock


class SidecarClientGuardsTest(unittest.TestCase):
    def setUp(self) -> None:
        self._env = {
            k: os.environ.get(k)
            for k in (
                "IDENTYCLAW_AUTH_HOST",
                "IDENTYCLAW_AUTH_PORT",
                "IDENTYCLAW_AUTH_HOST_ALLOW_NON_LOOPBACK",
                "IDENTYCLAW_SIDECAR_TOKEN",
            )
        }
        for k in self._env:
            os.environ.pop(k, None)
        import packages.common.sidecar_client as sc

        self.sc = importlib.reload(sc)

    def tearDown(self) -> None:
        for k, v in self._env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        importlib.reload(self.sc)

    def test_default_base_is_loopback(self) -> None:
        self.assertEqual(self.sc.sidecar_base(), "http://127.0.0.1:9910")

    def test_non_loopback_host_refused(self) -> None:
        os.environ["IDENTYCLAW_AUTH_HOST"] = "10.0.0.5"
        with self.assertRaises(ValueError):
            self.sc.sidecar_base()

    def test_non_loopback_opt_in(self) -> None:
        os.environ["IDENTYCLAW_AUTH_HOST"] = "10.0.0.5"
        os.environ["IDENTYCLAW_AUTH_HOST_ALLOW_NON_LOOPBACK"] = "true"
        self.assertEqual(self.sc.sidecar_base(), "http://10.0.0.5:9910")

    def test_redirects_refused(self) -> None:
        os.environ["IDENTYCLAW_SIDECAR_TOKEN"] = "test-token"
        class _Resp:
            def read(self):
                return b'{"ok":true}'

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_open(req, timeout=None):  # noqa: ANN001
            import urllib.error

            raise urllib.error.HTTPError(
                "http://evil.example/steal",
                302,
                "sidecar redirect refused",
                {},
                None,
            )

        with mock.patch.object(self.sc, "_opener") as opener:
            opener.return_value.open.side_effect = fake_open
            result = self.sc._post("/v1/validate_jwt", {"token": "x"})
        self.assertFalse(result.get("ok", True))
        self.assertEqual(result.get("_http_status"), 302)


if __name__ == "__main__":
    unittest.main()
