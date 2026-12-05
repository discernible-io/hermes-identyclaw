import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { encodeMfskPcm, decodeMfskPcm } from "../src/lib/channel.mjs";

describe("MFSK WAV round-trip (hola-mfsk PHY)", () => {
  it("writes and reads a mono s16le WAV with the framed text intact", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hola-mfsk-wav-"));
    const wav = path.join(dir, "proof.wav");
    const payload = "HEY/testtoken/0123456789abcdef0123456789abcdef/A";
    try {
      const encoded = encodeMfskPcm({ text: payload, out: wav });
      assert.equal(encoded.ok, true);
      assert.ok(encoded.pcmBase64);
      assert.equal(encoded.wav, path.resolve(wav));
      assert.ok(fs.existsSync(wav));
      assert.ok(encoded.wavBytes > 44);

      const decoded = decodeMfskPcm({ wav });
      assert.equal(decoded.ok, true);
      assert.equal(decoded.text, payload);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
