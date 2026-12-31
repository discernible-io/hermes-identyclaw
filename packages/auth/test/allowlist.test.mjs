import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertAllowedApiBaseUrl } from "../src/lib/local-auth.mjs";

describe("assertAllowedApiBaseUrl", () => {
  it("names the allowlist env vars and the sidecar restart step", () => {
    const prev = process.env.IDENTYCLAW_ALLOWED_BASE_URLS;
    const prevBase = process.env.IDENTYCLAW_BASE_URL;
    try {
      delete process.env.IDENTYCLAW_ALLOWED_BASE_URLS;
      process.env.IDENTYCLAW_BASE_URL = "https://api.identyclaw.com";
      assert.throws(
        () => assertAllowedApiBaseUrl("https://atelier.dihola.io:8787"),
        (err) => {
          assert.equal(err.code, "BASE_URL_NOT_ALLOWED");
          assert.match(String(err.message), /baseUrl not allowed/);
          assert.match(String(err.message), /IDENTYCLAW_ALLOWED_BASE_URLS/);
          assert.match(
            String(err.message),
            /hermes identyclaw sidecar stop && hermes identyclaw sidecar start/
          );
          assert.match(String(err.message), /\$HERMES_HOME\/\.env/);
          return true;
        }
      );
    } finally {
      if (prev === undefined) delete process.env.IDENTYCLAW_ALLOWED_BASE_URLS;
      else process.env.IDENTYCLAW_ALLOWED_BASE_URLS = prev;
      if (prevBase === undefined) delete process.env.IDENTYCLAW_BASE_URL;
      else process.env.IDENTYCLAW_BASE_URL = prevBase;
    }
  });
});
