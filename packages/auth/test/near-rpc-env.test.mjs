import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_NEAR_RPC_URL,
  applyPluginNearRpcEnv,
  ensureRoditCredentialEnv,
  resolveNearRpcUrl,
} from "../src/lib/paths.mjs";

const KEYS = [
  "NEAR_RPC_URL",
  "HERMES_HOME",
  "IDENTYCLAW_HOME",
  "HERMES_APP_DIR",
  "NEAR_CONTRACT_ID",
  "IDENTYCLAW_NEAR_CONTRACT_ID",
];

describe("plugin NEAR RPC config", () => {
  const saved = {};
  let tmp;

  beforeEach(() => {
    for (const k of KEYS) saved[k] = process.env[k];
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "idc-rpc-"));
    process.env.HERMES_HOME = tmp;
    process.env.IDENTYCLAW_HOME = tmp;
    delete process.env.HERMES_APP_DIR;
    delete process.env.NEAR_RPC_URL;
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("ignores profile .env and uses the stamped process env", () => {
    fs.writeFileSync(
      path.join(tmp, ".env"),
      "NEAR_RPC_URL=https://rpc.example.test/profile\n",
      "utf8"
    );
    assert.equal(resolveNearRpcUrl(), DEFAULT_NEAR_RPC_URL);
    process.env.NEAR_RPC_URL = "https://rpc.example.test/stamped";
    assert.equal(resolveNearRpcUrl(), "https://rpc.example.test/stamped");
    assert.equal(applyPluginNearRpcEnv(), "https://rpc.example.test/stamped");
  });

  it("defaults to FastNear when process env is unset", () => {
    assert.equal(DEFAULT_NEAR_RPC_URL, "https://rpc.mainnet.fastnear.com");
    assert.equal(resolveNearRpcUrl(), DEFAULT_NEAR_RPC_URL);
    assert.equal(applyPluginNearRpcEnv(), DEFAULT_NEAR_RPC_URL);
    assert.equal(process.env.NEAR_RPC_URL, DEFAULT_NEAR_RPC_URL);
  });

  it("does not load RPC from .env before RoditClient", () => {
    fs.writeFileSync(
      path.join(tmp, ".env"),
      'export NEAR_RPC_URL="https://rpc.example.test/quoted"\n',
      "utf8"
    );
    ensureRoditCredentialEnv();
    assert.equal(process.env.NEAR_RPC_URL, DEFAULT_NEAR_RPC_URL);
  });
});
