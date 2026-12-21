/**
 * Change-gated request cache for POST /v1/request.
 *
 * Motivation: some host APIs have endpoints that are cheap (a version/tip
 * hash) and sibling endpoints that are expensive (feeds, health walks) but
 * only change together. A caller may attach a `probe` to a request; the
 * sidecar runs the cheap probe first and, when the probe response is byte-
 * stable since the last identical main request, replays the cached main
 * response instead of re-running the expensive call.
 *
 * The cache is in-memory, per sidecar process, keyed by the full main
 * request (baseUrl + method + path + body). Any gate exposing a stable
 * version endpoint can use it; nothing here knows about specific APIs.
 */

/**
 * Deterministic JSON stringify (sorted object keys) so fingerprints do not
 * depend on property insertion order in upstream responses.
 */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(",")}}`;
}

/** Cache key for a main request. body is the raw JSON string or null. */
export function probeCacheKey({ baseUrl, method, path, body }) {
  return [
    baseUrl,
    String(method || "GET").toUpperCase(),
    path,
    body == null ? "" : String(body),
  ].join("\n");
}

/** Normalize a probe spec: "/path" or { method?, path, body? }. */
export function normalizeProbe(probe) {
  if (probe == null || probe === false) return null;
  if (typeof probe === "string") {
    if (!probe.startsWith("/")) {
      throw new Error("probe path must be absolute (e.g. /v1/tip)");
    }
    return { method: "GET", path: probe, body: null };
  }
  if (typeof probe !== "object") {
    throw new Error("probe must be a path string or an object");
  }
  const path = String(probe.path || "");
  if (!path.startsWith("/")) {
    throw new Error("probe path must be absolute (e.g. /v1/tip)");
  }
  return {
    method: String(probe.method || "GET").toUpperCase(),
    path,
    body: probe.body ?? null,
  };
}

export class ProbeCache {
  constructor({ maxEntries = 64 } = {}) {
    this.maxEntries = Math.max(1, Number(maxEntries) || 64);
    this.map = new Map();
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return null;
    // Refresh recency (Map iteration order = insertion order).
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key, entry) {
    this.map.delete(key);
    while (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
    this.map.set(key, entry);
  }

  clear() {
    this.map.clear();
  }
}

/**
 * Run a request through a change-gate probe.
 *
 * probe:     normalized probe spec or null
 * mainKey:   probeCacheKey(...) of the main request
 * runProbe:  async () => { ok, status, body } (cheap call)
 * runMain:   async () => { ok, status, ... } (the real call)
 * cache:     ProbeCache instance
 *
 * Returns the main result with `unchanged` (bool) and `probe` metadata.
 * Probe failure never blocks the main request — it only disables the
 * skip (and the caching for that round).
 */
export async function resolveWithProbe({
  probe,
  mainKey,
  runProbe,
  runMain,
  cache,
}) {
  if (!probe) {
    const result = await runMain();
    return { ...result, unchanged: false };
  }

  let fingerprint = null;
  let probeMeta = { path: probe.path, checked: true };
  try {
    const probeRes = await runProbe();
    const probeOk =
      probeRes && probeRes.ok !== false && Number(probeRes.status) < 400;
    if (probeOk) {
      fingerprint = stableStringify({
        status: probeRes.status,
        body: probeRes.body ?? null,
      });
    } else {
      probeMeta = {
        ...probeMeta,
        unchanged: false,
        note: "probe response not OK — ran the main request",
      };
    }
  } catch (err) {
    // Probe errors (expired session, network blip) must not mask the main
    // request: fall through and run it.
    probeMeta = { path: probe.path, checked: false, error: err?.message || String(err) };
  }

  if (fingerprint != null) {
    const cached = cache.get(mainKey);
    if (cached && cached.fingerprint === fingerprint) {
      return {
        ...cached.result,
        unchanged: true,
        probe: { ...probeMeta, unchanged: true },
      };
    }
  }

  const result = await runMain();
  // A stable probe must not replay a 401/403/503 as unchanged: true.
  const mainOk = result && result.ok !== false && Number(result.status) < 400;
  if (fingerprint != null && mainOk) {
    const clean = { ...result };
    delete clean.unchanged;
    delete clean.probe;
    cache.set(mainKey, { fingerprint, result: clean, at: Date.now() });
  }
  return { ...result, unchanged: false, probe: { ...probeMeta, unchanged: false } };
}
