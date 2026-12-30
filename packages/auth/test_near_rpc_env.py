"""NEAR RPC for Node children follows the active profile secret_scope."""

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

    def test_profile_secret_supplies_rpc(self) -> None:
        with mock.patch.object(
            node_bridge, "_get_secret", return_value="https://rpc.example.test/profile"
        ), mock.patch.object(node_bridge, "hermes_home", return_value=self.home):
            self.assertEqual(
                node_bridge.resolve_near_rpc_url(),
                "https://rpc.example.test/profile",
            )
            child = node_bridge._child_env()
        self.assertEqual(child.get("NEAR_RPC_URL"), "https://rpc.example.test/profile")

    def test_dotenv_and_process_env_are_ignored(self) -> None:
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
                node_bridge.DEFAULT_NEAR_RPC_URL,
            )
            child = node_bridge._child_env()
        self.assertEqual(child.get("NEAR_RPC_URL"), "https://rpc.mainnet.fastnear.com")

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

    def test_secrets_dir_ignores_process_wide_override(self) -> None:
        os.environ["IDENTYCLAW_SECRETS_DIR"] = str(self.home / "shared-secrets")
        with mock.patch.object(node_bridge, "_get_secret", return_value=""), mock.patch.object(
            node_bridge, "hermes_home", return_value=self.home
        ):
            self.assertEqual(node_bridge.secrets_dir(), self.home / "secrets")
            child = node_bridge._child_env()
        self.assertEqual(child.get("IDENTYCLAW_SECRETS_DIR"), str(self.home / "secrets"))

    def test_secrets_dir_uses_profile_secret_override(self) -> None:
        override = str(self.home / "profile-secrets")

        def fake_secret(name: str) -> str:
            return override if name == "IDENTYCLAW_SECRETS_DIR" else ""

        with mock.patch.object(node_bridge, "_get_secret", side_effect=fake_secret), mock.patch.object(
            node_bridge, "hermes_home", return_value=self.home
        ):
            self.assertEqual(node_bridge.secrets_dir(), Path(override).resolve())


if __name__ == "__main__":
    unittest.main()
