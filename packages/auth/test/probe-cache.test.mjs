import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ProbeCache,
  normalizeProbe,
  probeCacheKey,
  resolveWithProbe,
  stableStringify,
} from "../src/lib/probe-cache.mjs";

describe("stableStringify", () => {
  it("is order-independent for object keys", () => {
    assert.equal(stableStringify({ a: 1, b: [{ z: 3, y: 4 }] }), stableStringify({ b: [{ y: 4, z: 3 }], a: 1 }));
  });

  it("distinguishes different payloads", () => {
    assert.notEqual(stableStringify({ sha: "a" }), stableStringify({ sha: "b" }));
  });
});

describe("normalizeProbe", () => {
  it("accepts a string path as GET", () => {
    assert.deepEqual(normalizeProbe("/v1/tip"), { method: "GET", path: "/v1/tip", body: null });
  });

  it("accepts an object with explicit method", () => {
    assert.deepEqual(
      normalizeProbe({ method: "get", path: "/v1/health", body: { x: 1 } }),
      { method: "GET", path: "/v1/health", body: { x: 1 } }
    );
  });

  it("rejects relative paths", () => {
    assert.throws(() => normalizeProbe("v1/tip"), /absolute/);
    assert.throws(() => normalizeProbe({ path: "nope" }), /absolute/);
  });

  it("returns null for absent/false probes", () => {
    assert.equal(normalizeProbe(null), null);
    assert.equal(normalizeProbe(false), null);
  });
});

function makeCalls() {
  const calls = { probe: 0, main: 0 };
  return calls;
}

describe("resolveWithProbe", () => {
  it("runs the main request when no probe is given", async () => {
    const calls = makeCalls();
    const res = await resolveWithProbe({
      probe: null,
      mainKey: "k",
      runProbe: async () => {
        calls.probe++;
        return { ok: true, status: 200, body: "t" };
      },
      runMain: async () => {
        calls.main++;
        return { ok: true, status: 200, body: "big" };
      },
      cache: new ProbeCache(),
    });
    assert.equal(calls.probe, 0);
    assert.equal(calls.main, 1);
    assert.equal(res.unchanged, false);
  });

  it("skips the main request while the probe response is stable", async () => {
    const calls = makeCalls();
    const cache = new ProbeCache();
    const key = probeCacheKey({ baseUrl: "https://g", method: "GET", path: "/feed", body: null });
    const run = () =>
      resolveWithProbe({
        probe: normalizeProbe("/v1/tip"),
        mainKey: key,
        runProbe: async () => {
          calls.probe++;
          return { ok: true, status: 200, body: { sha: "same" } };
        },
        runMain: async () => {
          calls.main++;
          return { ok: true, status: 200, body: ["event"] };
        },
        cache,
      });

    const first = await run();
    assert.equal(first.unchanged, false);
    assert.equal(calls.main, 1);

    const second = await run();
    assert.equal(second.unchanged, true);
    assert.equal(calls.main, 1, "main request not re-run on stable probe");
    assert.deepEqual(second.body, ["event"], "cached body replayed");
  });

  it("re-runs the main request when the probe response changes", async () => {
    const calls = makeCalls();
    const cache = new ProbeCache();
    const key = probeCacheKey({ baseUrl: "https://g", method: "GET", path: "/feed", body: null });
    let sha = "one";
    const run = () =>
      resolveWithProbe({
        probe: normalizeProbe("/v1/tip"),
        mainKey: key,
        runProbe: async () => ({ ok: true, status: 200, body: { sha } }),
        runMain: async () => ({ ok: true, status: 200, body: `page-${sha}` }),
        cache,
      });

    await run();
    sha = "two";
    const second = await run();
    assert.equal(second.unchanged, false);
    assert.equal(second.body, "page-two");
  });

  it("falls through to the main request when the probe errors", async () => {
    const calls = makeCalls();
    const res = await resolveWithProbe({
      probe: normalizeProbe("/v1/tip"),
      mainKey: "k",
      runProbe: async () => {
        calls.probe++;
        throw new Error("session expired");
      },
      runMain: async () => {
        calls.main++;
        return { ok: true, status: 200, body: "x" };
      },
      cache: new ProbeCache(),
    });
    assert.equal(res.ok, true);
    assert.equal(res.unchanged, false);
    assert.match(res.probe.error, /session expired/);
  });

  it("does not cache a failed main response on a stable probe", async () => {
    const calls = makeCalls();
    const cache = new ProbeCache();
    const key = probeCacheKey({ baseUrl: "https://g", method: "GET", path: "/feed", body: null });
    const run = (main) =>
      resolveWithProbe({
        probe: normalizeProbe("/v1/tip"),
        mainKey: key,
        runProbe: async () => {
          calls.probe++;
          return { ok: true, status: 200, body: { sha: "same" } };
        },
        runMain: async () => {
          calls.main++;
          return main;
        },
        cache,
      });

    const failed = await run({ ok: false, status: 401, body: { error: "INVALIDATED_TOKEN" } });
    assert.equal(failed.unchanged, false);
    assert.equal(failed.status, 401);
    assert.equal(calls.main, 1);

    const retry = await run({ ok: true, status: 200, body: ["event"] });
    assert.equal(retry.unchanged, false, "failed main must not replay as unchanged");
    assert.equal(calls.main, 2);
    assert.deepEqual(retry.body, ["event"]);
  });

  it("treats a non-OK probe as changed", async () => {
    const calls = makeCalls();
    const res = await resolveWithProbe({
      probe: normalizeProbe("/v1/tip"),
      mainKey: "k",
      runProbe: async () => ({ ok: false, status: 500, body: "boom" }),
      runMain: async () => {
        calls.main++;
        return { ok: true, status: 200, body: "y" };
      },
      cache: new ProbeCache(),
    });
    assert.equal(calls.main, 1);
    assert.equal(res.unchanged, false);
  });

  it("keys on the full main request, not just the path", async () => {
    const cache = new ProbeCache();
    const mk = (body) =>
      probeCacheKey({ baseUrl: "https://g", method: "POST", path: "/v1/work", body });
    let fingerprintRuns = 0;
    const runWith = async (body) => {
      const res = await resolveWithProbe({
        probe: normalizeProbe("/v1/tip"),
        mainKey: mk(body),
        runProbe: async () => ({ ok: true, status: 200, body: "stable" }),
        runMain: async () => ({ ok: true, status: 200, body }),
        cache,
      });
      fingerprintRuns++;
      return res;
    };

    await runWith("a");
    const hit = await runWith("a");
    assert.equal(hit.unchanged, true);
    const miss = await runWith("b");
    assert.equal(miss.unchanged, false);
    assert.equal(fingerprintRuns, 3);
  });

  it("evicts the oldest entries beyond maxEntries", async () => {
    const cache = new ProbeCache({ maxEntries: 2 });
    const mk = (i) =>
      probeCacheKey({ baseUrl: "https://g", method: "GET", path: `/p${i}`, body: null });
    const runWith = (i) =>
      resolveWithProbe({
        probe: normalizeProbe("/v1/tip"),
        mainKey: mk(i),
        runProbe: async () => ({ ok: true, status: 200, body: "s" }),
        runMain: async () => ({ ok: true, status: 200, body: i }),
        cache,
      });

    await runWith(1);
    await runWith(2);
    await runWith(3); // evicts key(1)
    const again = await runWith(1);
    assert.equal(again.unchanged, false, "entry 1 was evicted");
  });
});
