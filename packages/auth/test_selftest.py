"""Selftest names the dead leg. A down webhook gateway is not a sidecar failure."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from selftest import probe_sidecar_leg, probe_version_leg, run_selftest  # noqa: E402


class SelftestTests(unittest.TestCase):
    def test_stale_pidfile_does_not_count_as_healthy(self):
        leg = probe_sidecar_leg(
            {"healthy": False, "pid": 99, "pid_alive": False, "stale_pidfile": True}
        )
        self.assertFalse(leg["ok"])
        self.assertEqual(leg["code"], "SIDECAR_DOWN")
        self.assertEqual(leg["liveness"], "socket")

    def test_version_skew_is_named(self):
        leg = probe_version_leg({"healthy": True, "api": "v0", "login_server": "/login_server"})
        self.assertFalse(leg["ok"])
        self.assertEqual(leg["code"], "SIDECAR_VERSION_MISMATCH")

    def test_dead_webhook_gateway_does_not_fail_auth_or_a2a(self):
        report = run_selftest(
            sidecar_status=lambda: {
                "healthy": True,
                "api": "v1",
                "login_server": "/v1/login_server",
                "pid": 1,
                "pid_alive": False,
                "stale_pidfile": True,
            },
            mint_hola=lambda: {"ok": True, "hola": "HOLA/example"},
            verify_hola=lambda line: {"ok": True, "verified": True},
            probe_webhook=lambda: {
                "name": "webhook_gateway",
                "ok": False,
                "code": "WEBHOOK_GATEWAY_DOWN",
                "affects_a2a": False,
            },
        )
        self.assertTrue(report["ok"])
        self.assertTrue(report["auth_ok"])
        self.assertFalse(report["webhook_ok"])
        self.assertEqual(report["webhook_gateway"]["code"], "WEBHOOK_GATEWAY_DOWN")
        self.assertNotIn("SIDECAR_UNAVAILABLE", report["note"])

    def test_sidecar_down_skips_hola_instead_of_looking_like_a_peer_401(self):
        report = run_selftest(
            sidecar_status=lambda: {"healthy": False, "pid": 5, "pid_alive": False},
            mint_hola=lambda: {"ok": True, "hola": "should-not-run"},
            verify_hola=lambda line: {"ok": True},
            probe_webhook=lambda: {"name": "webhook_gateway", "ok": True, "affects_a2a": False},
        )
        self.assertFalse(report["auth_ok"])
        mint = next(leg for leg in report["legs"] if leg["name"] == "hola_mint")
        self.assertTrue(mint["skipped"])
        self.assertEqual(mint["code"], "SIDECAR_DOWN")


if __name__ == "__main__":
    unittest.main()
