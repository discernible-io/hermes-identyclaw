#!/usr/bin/env node
/**
 * Thin shim to the published @rodit/hola-mfsk WAV CLI
 * (encode/decode mono s16le WAV for audit / air HOLA).
 *
 *   hola-mfsk encode 'HOLA/…' proof.wav
 *   hola-mfsk decode proof.wav --hola
 */
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import path from "node:path";

const require = createRequire(import.meta.url);
const entry = require.resolve("@rodit/hola-mfsk");
const cli = path.join(path.dirname(entry), "bin", "hola-mfsk.js");
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: "inherit",
});
process.exit(result.status == null ? 1 : result.status);
