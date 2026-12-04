"""Socket liveness, not the pidfile, decides sidecar health."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from node_bridge import interpret_sidecar_liveness  # noqa: E402


class SidecarLivenessTests(unittest.TestCase):
    def test_dead_pidfile_without_socket_is_not_healthy(self):
        judged = interpret_sidecar_liveness(
            socket_open=False,
            health_body={"ok": True, "service": "hermes-identyclaw-auth"},
            pid=4242,
            pid_alive=False,
        )
        self.assertFalse(judged["healthy"])
        self.assertEqual(judged["liveness"], "socket")
        self.assertTrue(judged["stale_pidfile"])

    def test_live_socket_is_healthy_and_stale_pidfile_is_only_a_flag(self):
        judged = interpret_sidecar_liveness(
            socket_open=True,
            health_body={
                "ok": True,
                "service": "hermes-identyclaw-auth",
                "api": "v1",
                "login_server": "/v1/login_server",
            },
            pid=4242,
            pid_alive=False,
        )
        self.assertTrue(judged["healthy"])
        self.assertTrue(judged["stale_pidfile"])
        self.assertEqual(judged["api"], "v1")

    def test_wrong_service_on_the_port_is_not_our_sidecar(self):
        judged = interpret_sidecar_liveness(
            socket_open=True,
            health_body={"ok": True, "service": "something-else"},
            pid=None,
            pid_alive=False,
        )
        self.assertFalse(judged["healthy"])
        self.assertFalse(judged["stale_pidfile"])


if __name__ == "__main__":
    unittest.main()
