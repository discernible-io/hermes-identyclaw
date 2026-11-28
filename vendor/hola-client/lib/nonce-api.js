/**
 * Fetch a fresh HOLA / file-sign watermark from GET /api/holanonce16ts (requires JWT).
 * No addressee — recipient/addressee is agent-side for file-sign envelopes.
 *
 * When watermark mint is enabled the API may also return optional `blockHash`
 * (NEAR tip base58) and `apiChallenge` (base64url Ed25519 over UTF-8
 * `blockHash + LF + timestamp`). Carry those verbatim in file-sign packages.
 *
 * @param {object} params
 * @param {string} params.baseUrl - API base URL (default https://api.identyclaw.com)
 * @param {string} params.jwt - Bearer JWT from POST /api/login
 * @returns {Promise<{
 *   noncetsHex: string,
 *   timestamp: string,
 *   length?: number,
 *   algorithm?: string,
 *   requestId?: string,
 *   blockHash?: string,
 *   apiChallenge?: string
 * }>}
 */
async function getNonce({ baseUrl = "https://api.identyclaw.com", jwt }) {
  if (!jwt || typeof jwt !== "string") {
    throw new Error("jwt is required");
  }

  const resp = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/holanonce16ts`, {
    headers: {
      authorization: `Bearer ${jwt}`
    }
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`GET /api/holanonce16ts failed: HTTP ${resp.status}${text ? ` — ${text.trim()}` : ""}`);
  }

  const data = await resp.json();
  if (!data.noncetsHex || !data.timestamp) {
    throw new Error("Nonce response missing noncetsHex or timestamp");
  }

  // Preserve optional watermark fields for file-sign (do not invent them).
  return data;
}

module.exports = {
  getNonce
};
