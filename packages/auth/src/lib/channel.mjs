/**
 * Thin HOLA channel codecs — QR payload + MFSK PCM / WAV.
 * Face ≠ proof. No Anam / LiveKit secrets here; reuse create_hola / verify_hola for trust.
 *
 * WAV encode/decode matches `@rodit/hola-mfsk` 0.1.2+ `hola-mfsk` CLI
 * (mono s16le PCM RIFF) so audit tooling and Hermes share one PHY.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function loadQr() {
  return require("@rodit/hola-qr");
}

function loadMfsk() {
  return require("@rodit/hola-mfsk");
}

/**
 * Encode text (HOLA / HEY / offer URL) to a QR PNG (base64) + optional deep link helpers.
 */
export async function encodeQrPayload(args = {}) {
  const qr = loadQr();
  const text = String(args.text || args.hola || args.payload || "").trim();
  if (!text) {
    return { ok: false, error: "text (or hola) is required" };
  }
  let payload = text;
  if (args.verifyOrigin && /^HOLA\//i.test(text)) {
    payload = qr.buildVerifyDeepLink(text, args.expect || args.tokenId || "", {
      verifyOrigin: args.verifyOrigin,
      destinatary: args.destinatary,
    });
  }
  const width = Number(args.width) || 360;
  const { png, rgba, width: w, height: h } = await qr.encodeQrRgba(payload, {
    width,
    height: Number(args.height) || width,
  });
  return {
    ok: true,
    payload,
    width: w,
    height: h,
    pngBase64: png.toString("base64"),
    rgbaBytes: rgba.length,
    note: "Face ≠ proof. Encode carries presentation bytes; trust is verify_hola / offer take.",
  };
}

/** Parse a scanned QR string into HOLA / offer / empty. */
export function decodeQrPayload(args = {}) {
  const qr = loadQr();
  const raw = String(args.text || args.payload || "").trim();
  if (!raw) return { ok: false, error: "text is required" };

  const offer = qr.extractOfferRedeemToken(raw);
  if (offer) {
    return {
      ok: true,
      kind: "offer",
      redeemToken: offer,
      note: "Redeem via POST /api/hola/offer/take — not a live HOLA line yet.",
    };
  }
  const fromQr = qr.extractHolaFromQrPayload(raw);
  if (fromQr?.hola) {
    return {
      ok: true,
      kind: "hola",
      hola: fromQr.hola,
      expectTokenId: fromQr.expectTokenId,
      preview: qr.holaLogPreview(fromQr.hola),
    };
  }
  const normalized = qr.normalizeHolaInput(raw, {
    verifyOrigin: args.verifyOrigin || "",
  });
  if (normalized.source === "raw" && /^HOLA\//i.test(normalized.hola)) {
    return {
      ok: true,
      kind: "hola",
      hola: normalized.hola,
      expectTokenId: null,
      preview: qr.holaLogPreview(normalized.hola),
    };
  }
  return {
    ok: false,
    error: "Not a HOLA line, verify deep link, or /o/{26} offer URL",
    source: normalized.source,
  };
}

/** Write mono s16le PCM RIFF WAV (same layout as `hola-mfsk encode`). */
export function writeWavS16le(filePath, samples, sampleRate) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i += 1) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  fs.writeFileSync(filePath, buf);
  return { path: path.resolve(filePath), bytes: buf.length, sampleRate, samples: samples.length };
}

/** Read mono s16le PCM RIFF WAV (same constraints as `hola-mfsk decode`). */
export function readWavS16le(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF") {
    throw new Error("not a RIFF WAV");
  }
  if (buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("not a WAVE file");
  }

  let offset = 12;
  let sampleRate = null;
  let channels = null;
  let bits = null;
  let dataOffset = null;
  let dataBytes = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    if (id === "fmt ") {
      const format = buf.readUInt16LE(chunkStart);
      if (format !== 1) throw new Error("only PCM WAV supported");
      channels = buf.readUInt16LE(chunkStart + 2);
      sampleRate = buf.readUInt32LE(chunkStart + 4);
      bits = buf.readUInt16LE(chunkStart + 14);
    } else if (id === "data") {
      dataOffset = chunkStart;
      dataBytes = size;
      break;
    }
    offset = chunkStart + size + (size % 2);
  }
  if (channels !== 1) throw new Error("only mono WAV supported");
  if (bits !== 16) throw new Error("only 16-bit PCM WAV supported");
  if (sampleRate == null || dataOffset == null || dataBytes == null) {
    throw new Error("WAV missing fmt/data chunk");
  }
  const samples = new Int16Array(dataBytes / 2);
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = buf.readInt16LE(dataOffset + i * 2);
  }
  return { samples, sampleRate };
}

/** Encode framed text (usually HOLA or HEY) to Int16 PCM (base64) and optional WAV. */
export function encodeMfskPcm(args = {}) {
  const mfsk = loadMfsk();
  const text = String(args.text || args.hola || "").trim();
  if (!text) return { ok: false, error: "text (or hola) is required" };
  const sampleRate = Number(args.sampleRate) || mfsk.FSK_SAMPLE_RATE;
  const encoded = mfsk.encodeHolaToPcm(text, { sampleRate });
  const buf = Buffer.from(
    encoded.samples.buffer,
    encoded.samples.byteOffset,
    encoded.samples.byteLength
  );
  const out = {
    ok: true,
    sampleRate: encoded.sampleRate,
    durationMs: encoded.durationMs,
    pcmBase64: buf.toString("base64"),
    layout: encoded.layout,
    tonesHz: [...mfsk.FSK_TONES_HZ],
    baud: mfsk.FSK_BAUD,
    note: "4-tone MFSK (not Morse). Host plays PCM/WAV; trust is still verify_hola.",
  };
  const wavPath = String(args.out || args.wav || "").trim();
  if (wavPath) {
    const written = writeWavS16le(wavPath, encoded.samples, encoded.sampleRate);
    out.wav = written.path;
    out.wavBytes = written.bytes;
  }
  return out;
}

/** Decode Int16 PCM (base64) or mono s16le WAV to framed text / HOLA. */
export function decodeMfskPcm(args = {}) {
  const mfsk = loadMfsk();
  const wavPath = String(args.wav || args.path || "").trim();
  let samples;
  let sampleRate = Number(args.sampleRate) || mfsk.FSK_SAMPLE_RATE;
  if (wavPath) {
    const wav = readWavS16le(wavPath);
    samples = wav.samples;
    sampleRate = Number(args.sampleRate) || wav.sampleRate;
  } else {
    const b64 = String(args.pcmBase64 || args.pcm || "").trim();
    if (!b64) {
      return { ok: false, error: "pcmBase64 or wav path is required (Int16 LE PCM / mono WAV)" };
    }
    const buf = Buffer.from(b64, "base64");
    if (buf.byteLength < 16 || buf.byteLength % 2 !== 0) {
      return { ok: false, error: "pcmBase64 must be even-length Int16 LE bytes" };
    }
    samples = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  }
  const opts =
    args.sofOffset != null ? { sofOffset: Number(args.sofOffset) } : undefined;
  const framed = mfsk.decodePcmToFramedText(samples, sampleRate, opts);
  const hola = mfsk.decodePcmToHola(samples, sampleRate, opts);
  return {
    ok: true,
    text: framed.text,
    hola: hola.hola,
    sampleRate,
    wav: wavPath || undefined,
  };
}

/** Optional presence control-plane stub (worker owns Anam/LiveKit secrets). */
export function presenceStatus(args = {}) {
  const base = String(
    args.controlUrl || process.env.IDENTYCLAW_PRESENCE_CONTROL_URL || ""
  ).replace(/\/$/, "");
  if (!base) {
    return {
      ok: false,
      error:
        "Presence control plane not configured (IDENTYCLAW_PRESENCE_CONTROL_URL). " +
        "Do not put ANAM_API_KEY / LiveKit API secret in the auth sidecar.",
      contract: {
        tracks: ["agent-face", "agent-qr", "agent-audio"],
        topic: "identyclaw.welcome",
        ops: ["start", "stop", "speak", "status"],
        proofSource: ["demo-oracle", "agent-hola"],
      },
    };
  }
  return {
    ok: true,
    controlUrl: base,
    note: "Call presence_start|stop|speak|status against the worker control plane — secrets stay on the worker.",
  };
}
