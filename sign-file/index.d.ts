/**
 * Entry types for @rodit/sign-file — create identyclaw.filesign.v1 packages.
 */

export declare const DEFAULT_BASE: string;
export declare const FILESIGN_PROFILE: "identyclaw.filesign.v1";
export declare const HASH_ALG: "sha256";
export declare const MODES: readonly ["raw", "jcs", "prehash"];

export declare function defaultBaseUrl(): string;
export declare function canonicalize(value: unknown): string;
export declare function parseCanonicalJson(text: string): unknown;
export declare function normalizeMode(mode?: string): string;
export declare function validateSha256Hex(hex: string): string;

export declare function buildEnvelope(
  args: Record<string, unknown>
): Record<string, unknown>;

export declare function envelopeSigningBytes(
  envelope: Record<string, unknown>
): Uint8Array;

export declare function signEnvelope(
  envelope: Record<string, unknown>,
  secretKey: Uint8Array
): { envelope: Record<string, unknown>; agentSig: string; publicKey: string };

export declare function apiChallengeMessage(
  blockHash: string,
  timestamp: string
): string;

export declare function hashFile(
  filePath: string,
  opts?: { mode?: string }
): Promise<{
  ok: boolean;
  path: string;
  mode: string;
  hashAlg: string;
  hash: string;
  bytes: number;
}>;

export declare function fetchHolanonce(options: {
  baseUrl?: string;
  jwt: string;
}): Promise<{
  timestamp: string;
  noncetsHex: string;
  blockHash?: string;
  apiChallenge?: string;
  algorithm?: string;
  requestId?: string;
  length?: unknown;
}>;

export interface SignFileOptions {
  path?: string | null;
  hash?: string | null;
  mode?: string | null;
  addressee: string;
  nearPrivateKey: string;
  roditId: string;
  jwt?: string;
  baseUrl?: string;
  filename?: string | null;
  mediaType?: string | null;
  soleControl?: boolean;
  allowLegacy?: boolean | null;
  watermark?: Record<string, unknown> | null;
}

export interface SignFileResult {
  ok: boolean;
  package: {
    envelope: Record<string, unknown>;
    agentSig: string;
    publicKey: string;
  };
  watermark: {
    algorithm?: string;
    requestId?: string;
    hasBlockHash: boolean;
    hasApiChallenge: boolean;
  };
}

export declare function signFile(options: SignFileOptions): Promise<SignFileResult>;
