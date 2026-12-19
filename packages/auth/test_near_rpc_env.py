"""NEAR RPC for Node children follows plugin/profile config."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import node_bridge  # noqa: E402


class NearRpcEnvTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.home = Path(self._tmp.name)
        self._env = mock.patch.dict(
            os.environ,
            {
                "HERMES_HOME": str(self.home),
                "IDENTYCLAW_HOME": str(self.home),
            },
            clear=False,
        )
        self._env.start()
        os.environ.pop("NEAR_RPC_URL", None)
        os.environ.pop("HERMES_APP_DIR", None)

    def tearDown(self) -> None:
        self._env.stop()
        self._tmp.cleanup()

    def test_profile_dotenv_supplies_rpc_when_process_env_unset(self) -> None:
        (self.home / ".env").write_text(
            "NEAR_RPC_URL=https://rpc.example.test/profile\n",
            encoding="utf-8",
        )
        with mock.patch.object(node_bridge, "_get_secret", return_value=""), mock.patch.object(
            node_bridge, "hermes_home", return_value=self.home
        ):
            self.assertEqual(
                node_bridge.resolve_near_rpc_url(),
                "https://rpc.example.test/profile",
            )
            child = node_bridge._child_env()
        self.assertEqual(child.get("NEAR_RPC_URL"), "https://rpc.example.test/profile")

    def test_process_env_overrides_profile_dotenv(self) -> None:
        (self.home / ".env").write_text(
            "NEAR_RPC_URL=https://rpc.example.test/profile\n",
            encoding="utf-8",
        )
        os.environ["NEAR_RPC_URL"] = "https://rpc.example.test/process"
        with mock.patch.object(node_bridge, "_get_secret", return_value=""), mock.patch.object(
            node_bridge, "hermes_home", return_value=self.home
        ):
            self.assertEqual(
                node_bridge.resolve_near_rpc_url(),
                "https://rpc.example.test/process",
            )
            child = node_bridge._child_env()
        self.assertEqual(child.get("NEAR_RPC_URL"), "https://rpc.example.test/process")

    def test_unset_rpc_defaults_to_fastnear(self) -> None:
        with mock.patch.object(node_bridge, "_get_secret", return_value=""), mock.patch.object(
            node_bridge, "hermes_home", return_value=self.home
        ):
            self.assertEqual(
                node_bridge.resolve_near_rpc_url(),
                node_bridge.DEFAULT_NEAR_RPC_URL,
            )
            child = node_bridge._child_env()
        self.assertEqual(child.get("NEAR_RPC_URL"), "https://rpc.mainnet.fastnear.com")


if __name__ == "__main__":
    unittest.main()
