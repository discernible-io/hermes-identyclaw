import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createAuthServer } from "../src/server.mjs";
import {
  buildAudienceRodit,
  extractLoginPeerRoditIdFromSub,
  resolveInboundAudience,
} from "../src/lib/rodit.mjs";

describe("extractLoginPeerRoditIdFromSub", () => {
  it("pulls the peer token_id from the login JWT sub claim", () => {
    assert.equal(
      extractLoginPeerRoditIdFromSub(
        "bc=near.org;sc=genaaaa-identyclaw-com.near;id=abc;id=def;sub=bdshbmlhsdbh"
      ),
      "bdshbmlhsdbh"
    );
  });

  it("returns empty when sub has no peer suffix", () => {
    assert.equal(extractLoginPeerRoditIdFromSub("bare-subject"), "");
    assert.equal(extractLoginPeerRoditIdFromSub(""), "");
    assert.equal(extractLoginPeerRoditIdFromSub(null), "");
  });
});

describe("buildAudienceRodit", () => {
  it("stamps owner_id and subject URL like OpenClaw inbound", () => {
    const rodit = buildAudienceRodit({
      audience: "owner-abc",
      issuer: "https://agent.example.com",
    });
    assert.equal(rodit.owner_id, "owner-abc");
    assert.equal(rodit.token_id, "a2a-inbound");
    assert.equal(
      rodit.metadata.subjectuniqueidentifier_url,
      "https://agent.example.com"
    );
  });
});

describe("resolveInboundAudience", () => {
  it("falls back to IDENTYCLAW_JWT_* when passport is unavailable", async () => {
    const prevAud = process.env.IDENTYCLAW_JWT_AUDIENCE;
    const prevIss = process.env.IDENTYCLAW_JWT_ISSUER;
    const prevCred = process.env.NEAR_CREDENTIALS_FILE_PATH;
    const prevSrc = process.env.RODIT_NEAR_CREDENTIALS_SOURCE;
    try {
      delete process.env.NEAR_CREDENTIALS_FILE_PATH;
      delete process.env.RODIT_NEAR_CREDENTIALS_SOURCE;
      delete process.env.IDENTYCLAW_ACCOUNT_ID;
      process.env.IDENTYCLAW_JWT_AUDIENCE = "fallback-owner";
      process.env.IDENTYCLAW_JWT_ISSUER = "https://api.example.com/";
      const resolved = await resolveInboundAudience({});
      assert.equal(resolved.audience, "fallback-owner");
      assert.equal(resolved.issuer, "https://api.example.com");
    } finally {
      if (prevAud === undefined) delete process.env.IDENTYCLAW_JWT_AUDIENCE;
      else process.env.IDENTYCLAW_JWT_AUDIENCE = prevAud;
      if (prevIss === undefined) delete process.env.IDENTYCLAW_JWT_ISSUER;
      else process.env.IDENTYCLAW_JWT_ISSUER = prevIss;
      if (prevCred === undefined) delete process.env.NEAR_CREDENTIALS_FILE_PATH;
      else process.env.NEAR_CREDENTIALS_FILE_PATH = prevCred;
      if (prevSrc === undefined) delete process.env.RODIT_NEAR_CREDENTIALS_SOURCE;
      else process.env.RODIT_NEAR_CREDENTIALS_SOURCE = prevSrc;
    }
  });
});

function authHeaders(token, extra = {}) {
  return {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    ...extra,
  };
}


describe("normalizeSidecarToken", () => {
  it("strips surrounding shell quotes from env-shaped values", async () => {
    const { normalizeSidecarToken } = await import("../src/lib/local-auth.mjs");
    assert.equal(normalizeSidecarToken('"abc"'), "abc");
    assert.equal(normalizeSidecarToken("'abc'"), "abc");
    assert.equal(normalizeSidecarToken("abc"), "abc");
    assert.equal(normalizeSidecarToken('  "abc" \n'), "abc");
  });
});

describe("normalizeHttpHeaders / extractWebhookSignerKey", () => {
  it("lowercases title-case RODiT headers so SDK lookup finds the signer", async () => {
    const { normalizeHttpHeaders, extractWebhookSignerKey } = await import(
      "../src/lib/rodit.mjs"
    );
    const implicit =
      "684deb8e6e2ca51d4ec9cd47021f67507ae24dd4e15c52f64694c45d50165216";
    const titleCase = {
      "X-Signature": "dead",
      "X-Timestamp": "1",
      "X-Rodit-Implicit-Account": implicit,
    };
    const normalized = normalizeHttpHeaders(titleCase);
    assert.equal(normalized["x-rodit-implicit-account"], implicit);
    assert.equal(normalized["X-Rodit-Implicit-Account"], undefined);

    const resolution = extractWebhookSignerKey(titleCase);
    assert.ok(resolution?.key, "expected derived key from implicit account");
    assert.equal(resolution.source, "implicit_account");
    assert.equal(resolution.implicitAccount, implicit.toLowerCase());
  });
});

describe("auth sidecar HTTP surface", () => {
  it("serves /health on localhost without credentials", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.service, "hermes-identyclaw-auth");
      assert.equal(body.api, "v1");
      assert.equal(body.login_server, "/v1/login_server");
      assert.equal(body.liveness, "socket");
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("rejects mutating routes without bearer token", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/ensure_session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 401);
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("rejects non-JSON Content-Type", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/ensure_session`, {
        method: "POST",
        headers: {
          authorization: "Bearer test-token",
          "content-type": "text/plain",
        },
        body: "{}",
      });
      assert.equal(res.status, 415);
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("rejects ensure_session for non-allowlisted baseUrl", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/ensure_session`, {
        method: "POST",
        headers: authHeaders("test-token"),
        body: JSON.stringify({ baseUrl: "https://evil.example" }),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.match(String(body.error || ""), /not allowed/i);
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("rejects validate_jwt without jwt payload token", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/validate_jwt`, {
        method: "POST",
        headers: authHeaders("test-token"),
        body: JSON.stringify({ token: "" }),
      });
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.valid, false);
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("hashes a local file via /v1/hash_file", async () => {
    const os = await import("node:os");
    const path = await import("node:path");
    const fs = await import("node:fs");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filesign-side-"));
    const filePath = path.join(dir, "a.bin");
    fs.writeFileSync(filePath, "abc");
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/hash_file`, {
        method: "POST",
        headers: authHeaders("test-token"),
        body: JSON.stringify({ path: filePath, mode: "raw" }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.hashAlg, "sha256");
      assert.match(body.hash, /^[0-9a-f]{64}$/);
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exposes /api/login/timestamp with bearer token", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/login/timestamp`, {
        headers: { authorization: "Bearer test-token" },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(typeof body.timestamp, "number");
      assert.equal(typeof body.timestamp_iso, "string");
      // rodit-auth-be 11.0.0: the challenge must carry the single-use nonce.
      assert.equal(typeof body.nonce, "string");
      assert.ok(body.nonce.length > 0, "nonce must be non-empty");
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("rejects POST /api/login without the challenge nonce", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/login`, {
        method: "POST",
        headers: authHeaders("test-token"),
        body: JSON.stringify({
          accountid: "a".repeat(64),
          timestamp_iso: new Date().toISOString(),
          base64url_signature: "x",
        }),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.error, "LOGIN_NONCE_REQUIRED");
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("accepts a caller-issued login nonce past the LOGIN_NONCE_REQUIRED gate", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/login`, {
        method: "POST",
        headers: authHeaders("test-token"),
        body: JSON.stringify({
          accountid: "a".repeat(64),
          timestamp: Math.floor(Date.now() / 1000),
          nonce: "clientIssuedNonce01",
          base64url_signature: "x",
        }),
      });
      const body = await res.json();
      assert.notEqual(body.error, "LOGIN_NONCE_REQUIRED");
      assert.notEqual(res.status, 400);
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
    }
  });

  it("returns 503 from /v1/own_passport without credentials", async () => {
    const prevCred = process.env.NEAR_CREDENTIALS_FILE_PATH;
    const prevSrc = process.env.RODIT_NEAR_CREDENTIALS_SOURCE;
    delete process.env.NEAR_CREDENTIALS_FILE_PATH;
    delete process.env.RODIT_NEAR_CREDENTIALS_SOURCE;
    delete process.env.IDENTYCLAW_ACCOUNT_ID;
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await new Promise((resolve, reject) => {
      svc.server.listen(0, "127.0.0.1", () => resolve());
      svc.server.once("error", reject);
    });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/own_passport`, {
        headers: { authorization: "Bearer test-token" },
      });
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.ok, false);
    } finally {
      await new Promise((resolve) => svc.server.close(resolve));
      if (prevCred === undefined) delete process.env.NEAR_CREDENTIALS_FILE_PATH;
      else process.env.NEAR_CREDENTIALS_FILE_PATH = prevCred;
      if (prevSrc === undefined) delete process.env.RODIT_NEAR_CREDENTIALS_SOURCE;
      else process.env.RODIT_NEAR_CREDENTIALS_SOURCE = prevSrc;
    }
  });
});

describe("list_sessions never leaks jwt", () => {
  it("session listing shape omits jwt fields", async () => {
    const { listSessions } = await import("../src/lib/session.mjs");
    const out = listSessions();
    assert.equal(out.ok, true);
    assert.ok(Array.isArray(out.sessions));
    for (const s of out.sessions) {
      assert.equal("jwt" in s, false);
      assert.equal("jwt_token" in s, false);
    }
  });
});

describe("logout clears cached jwt", () => {
  it("POSTs /api/logout then removes jwt file and sessions meta", async () => {
    const os = await import("node:os");
    const path = await import("node:path");
    const fs = await import("node:fs");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "identyclaw-logout-"));
    const prevHome = process.env.IDENTYCLAW_HOME;
    const prevBase = process.env.IDENTYCLAW_BASE_URL;
    const prevFetch = globalThis.fetch;
    process.env.IDENTYCLAW_HOME = tmp;
    process.env.IDENTYCLAW_BASE_URL = "https://api.example.test";
    try {
      const { saveJwt, loadJwt, loadSessionsMeta } = await import("../src/lib/paths.mjs");
      const { logout, listSessions } = await import("../src/lib/session.mjs");
      const baseUrl = "https://api.example.test";
      let logoutCalls = 0;
      globalThis.fetch = async (url, opts = {}) => {
        assert.equal(String(url), `${baseUrl}/api/logout`);
        assert.equal(opts.method, "POST");
        assert.equal(opts.headers.authorization, "Bearer fake.jwt.token");
        logoutCalls += 1;
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      };

      saveJwt("fake.jwt.token", baseUrl, { tokenId: "t1", accountid: "acct" });
      assert.ok(loadJwt(baseUrl));
      assert.ok(loadSessionsMeta()[baseUrl]);

      const out = await logout({ baseUrl });
      assert.equal(out.ok, true);
      assert.equal(out.cleared, true);
      assert.equal(out.remote.attempted, true);
      assert.equal(out.remote.ok, true);
      assert.equal(out.remote.status, 200);
      assert.equal(logoutCalls, 1);
      assert.equal(loadJwt(baseUrl), null);
      assert.equal(loadSessionsMeta()[baseUrl], undefined);
      assert.equal(
        listSessions().sessions.some((s) => s.baseUrl === baseUrl),
        false
      );

      const again = await logout({ baseUrl });
      assert.equal(again.ok, true);
      assert.equal(again.cleared, false);
      assert.equal(again.remote.attempted, false);
      assert.equal(logoutCalls, 1);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevHome === undefined) delete process.env.IDENTYCLAW_HOME;
      else process.env.IDENTYCLAW_HOME = prevHome;
      if (prevBase === undefined) delete process.env.IDENTYCLAW_BASE_URL;
      else process.env.IDENTYCLAW_BASE_URL = prevBase;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("sidecar API pin", () => {
  it("answers legacy POST /login_server with SIDECAR_VERSION_MISMATCH, not 401", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await svc.listen({ retries: 1, delayMs: 0 });
    const { port } = svc.server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/login_server`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(res.status, 426);
      const body = await res.json();
      assert.equal(body.code, "SIDECAR_VERSION_MISMATCH");
      assert.equal(body.expected_path, "/v1/login_server");
    } finally {
      await svc.close();
    }
  });

  it("names EADDRINUSE after the bind retry is exhausted", async () => {
    const first = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await first.listen({ retries: 1, delayMs: 0 });
    const { port } = first.server.address();
    const second = createAuthServer({ host: "127.0.0.1", port, token: "test-token" });
    try {
      await assert.rejects(
        () => second.listen({ retries: 2, delayMs: 10 }),
        (err) => err.code === "EADDRINUSE" && /EADDRINUSE/.test(err.message)
      );
    } finally {
      await first.close();
    }
  });

  it("rejects a toy token and a repeat of that token", async () => {
    const svc = createAuthServer({ host: "127.0.0.1", port: 0, token: "test-token" });
    await svc.listen({ retries: 1, delayMs: 0 });
    const { port } = svc.server.address();
    const toy = "toy.not-a-passport.token";
    try {
      for (let i = 0; i < 2; i++) {
        const res = await fetch(`http://127.0.0.1:${port}/v1/validate_jwt`, {
          method: "POST",
          headers: authHeaders("test-token"),
          body: JSON.stringify({ token: toy }),
        });
        assert.equal(res.status, 401);
        const body = await res.json();
        assert.equal(body.valid, false);
      }
    } finally {
      await svc.close();
    }
  });
});

describe("read-only secret mount", () => {
  it("uses a host-provided IDENTYCLAW_SIDECAR_TOKEN and refuses to invent one", async () => {
    const os = await import("node:os");
    const path = await import("node:path");
    const fs = await import("node:fs");
    const { loadOrCreateSidecarToken } = await import("../src/lib/local-auth.mjs");
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "identyclaw-ro-home-"));
    const ro = fs.mkdtempSync(path.join(os.tmpdir(), "identyclaw-ro-sec-"));
    fs.chmodSync(ro, 0o555);
    const prevHome = process.env.IDENTYCLAW_HOME;
    const prevToken = process.env.IDENTYCLAW_SIDECAR_TOKEN;
    process.env.IDENTYCLAW_HOME = home;
    try {
      process.env.IDENTYCLAW_SIDECAR_TOKEN = "host-mount-token";
      assert.equal(
        loadOrCreateSidecarToken({ tokenPath: path.join(ro, "sidecar-token") }),
        "host-mount-token"
      );
      delete process.env.IDENTYCLAW_SIDECAR_TOKEN;
      assert.throws(
        () => loadOrCreateSidecarToken({ tokenPath: path.join(ro, "sidecar-token") }),
        (err) => err.code === "SECRETS_READONLY"
      );
    } finally {
      if (prevHome === undefined) delete process.env.IDENTYCLAW_HOME;
      else process.env.IDENTYCLAW_HOME = prevHome;
      if (prevToken === undefined) delete process.env.IDENTYCLAW_SIDECAR_TOKEN;
      else process.env.IDENTYCLAW_SIDECAR_TOKEN = prevToken;
      fs.chmodSync(ro, 0o700);
      fs.rmSync(ro, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe("offline file-sign verify", () => {
  it("does not call the network when skipHmacApi is set", async () => {
    let calls = 0;
    const prev = globalThis.fetch;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response("no", { status: 500 });
    };
    try {
      const { verifyFile } = await import("../src/lib/file-sign.mjs");
      const report = await verifyFile({
        hash: "ab".repeat(32),
        sig: { schema: "not-a-package" },
        skipHmacApi: true,
        useRpc: false,
      });
      assert.equal(calls, 0);
      assert.equal(report.verified, false);
    } finally {
      globalThis.fetch = prev;
    }
  });
});
