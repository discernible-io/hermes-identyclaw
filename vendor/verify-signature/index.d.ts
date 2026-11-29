/**
 * Entry types for @rodit/verify-signature — verify identyclaw.filesign.v1 packages.
 */

export declare const DEFAULT_BASE: string;
export declare const FILESIGN_PROFILE: "identyclaw.filesign.v1";

export interface VerifyFileOptions {
  path?: string | null;
  hash?: string | null;
  /** Detached package object, JSON string, or path to package JSON */
  sig: unknown;
  apiPublicKey?: string | null;
  expectedAddressee?: string | null;
  baseUrl?: string;
  skipHmacApi?: boolean;
}

export interface SignatureReport {
  ok: boolean;
  verified: boolean;
  profile?: string | null;
  who?: string | null;
  tip?: string | null;
  actualTimestamp?: string | null;
  challengePath?: string | null;
  hash?: string | null;
  mode?: string | null;
  reasons?: string[];
  human?: string;
  [key: string]: unknown;
}

export declare function verifyFile(
  options: VerifyFileOptions
): Promise<SignatureReport>;

export declare function verifyPackage(options: {
  package: unknown;
  path?: string | null;
  hash?: string | null;
  apiPublicKey?: string | null;
  expectedAddressee?: string | null;
}): SignatureReport;

export declare function buildSignatureReport(
  options: VerifyFileOptions
): Promise<SignatureReport>;

export declare function formatHumanReport(
  report: SignatureReport,
  envelope?: Record<string, unknown> | null
): string;

export declare function canonicalize(value: unknown): string;
export declare function parseCanonicalJson(text: string): unknown;
export declare function normalizeMode(mode?: string): string;
export declare function validateSha256Hex(hex: string): string;
export declare function apiChallengeMessage(
  blockHash: string,
  timestamp: string
): string;
export declare function verifyApiChallenge(args: {
  apiChallenge: string;
  blockHash: string;
  timestamp: string;
  apiPublicKey: string | Uint8Array;
}): { checked: boolean; valid: boolean | null };

export declare function buildEnvelope(
  args: Record<string, unknown>
): Record<string, unknown>;

export declare function signEnvelope(
  envelope: Record<string, unknown>,
  secretKey: Uint8Array
): { envelope: Record<string, unknown>; agentSig: string; publicKey: string };

export declare function fetchApiPubkey(
  baseUrl?: string
): Promise<string | null>;

export declare function checkHmacIssuance(args: {
  baseUrl?: string;
  blockHash: string;
  timestamp: string;
  noncetsHex: string;
}): Promise<{
  ok: boolean;
  checked: boolean;
  reason?: string | null;
  unavailable?: boolean;
  algorithm?: string;
}>;
