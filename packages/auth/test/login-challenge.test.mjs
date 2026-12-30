import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  loginResultCode,
  selfIssuedLoginOptions,
  shouldFallbackToPeerLoginChallenge,
} from "../src/lib/login-challenge.mjs";
import {
  createLoginTimestampChallenge,
  loginWithSelfIssuedChallenge,
} from "../src/lib/rodit.mjs";

describe("selfIssuedLoginOptions", () => {
  it("passes timestamp + nonce so login_server skips GET /api/login/timestamp", () => {
    const opts = selfIssuedLoginOptions("https://peer.example", {
      timestamp: 1_800_000_000,
      timestamp_iso: "2027-01-15T08:00:00.000Z",
      nonce: "abc123XYZ_-",
    });
    assert.deepEqual(opts, {
      apiEndpoint: "https://peer.example",
      timestamp: 1_800_000_000,
      nonce: "abc123XYZ_-",
    });
  });

  it("rejects a missing nonce", () => {
    assert.throws(
      () => selfIssuedLoginOptions("https://peer.example", { timestamp: 1 }),
      /nonce required/
    );
  });
});

describe("shouldFallbackToPeerLoginChallenge", () => {
  it("does not fall back on a successful mint", () => {
    assert.equal(
      shouldFallbackToPeerLoginChallenge({ jwt_token: "jwt" }),
      false
    );
  });

  it("falls back when the peer rejects the self-issued clock", () => {
    assert.equal(
      shouldFallbackToPeerLoginChallenge({
        error: "Login challenge timestamp invalid",
        errorCode: "LOGIN_CHALLENGE_TIMESTAMP_INVALID",
      }),
      true
    );
    assert.equal(
      shouldFallbackToPeerLoginChallenge({
        error: "timestamp too old; check clock skew",
      }),
      true
    );
  });

  it("does not fall back on signature or nonce failures", () => {
    assert.equal(
      shouldFallbackToPeerLoginChallenge({
        error: "bad signature",
        errorCode: "LOGIN_BASE64URL_SIGNATURE_INVALID",
      }),
      false
    );
    assert.equal(
      shouldFallbackToPeerLoginChallenge({
        error: "replay",
        errorCode: "LOGIN_NONCE_REPLAY",
      }),
      false
    );
    assert.equal(loginResultCode({ failureReason: "TIMESTAMP_EXPIRED" }), "TIMESTAMP_EXPIRED");
  });
});

describe("loginWithSelfIssuedChallenge", () => {
  it("mints timestamp + nonce locally and does not fetch a peer challenge", async () => {
    const challenge = await createLoginTimestampChallenge();
    assert.equal(typeof challenge.timestamp, "number");
    assert.equal(typeof challenge.nonce, "string");
    assert.ok(challenge.nonce.length >= 8);

    const calls = [];
    const result = await loginWithSelfIssuedChallenge(async (opts) => {
      calls.push(opts);
      return { jwt_token: "peer.jwt" };
    }, "https://peer.example");

    assert.equal(result.jwt_token, "peer.jwt");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].apiEndpoint, "https://peer.example");
    assert.equal(typeof calls[0].timestamp, "number");
    assert.equal(typeof calls[0].nonce, "string");
    assert.ok(calls[0].nonce.length >= 8);
  });

  it("retries with the peer challenge only after a clock rejection", async () => {
    const calls = [];
    const result = await loginWithSelfIssuedChallenge(async (opts) => {
      calls.push(opts);
      if (opts.timestamp) {
        return {
          error: "Login challenge timestamp invalid",
          errorCode: "LOGIN_CHALLENGE_TIMESTAMP_INVALID",
        };
      }
      return { jwt_token: "fallback.jwt" };
    }, "https://peer.example");

    assert.equal(result.jwt_token, "fallback.jwt");
    assert.equal(calls.length, 2);
    assert.equal(typeof calls[0].timestamp, "number");
    assert.deepEqual(calls[1], { apiEndpoint: "https://peer.example" });
  });
});
