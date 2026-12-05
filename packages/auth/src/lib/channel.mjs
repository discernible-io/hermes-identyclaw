/**
 * Thin HOLA channel codecs — QR payload + MFSK PCM.
 * Face ≠ proof. No Anam / LiveKit secrets here; reuse create_hola / verify_hola for trust.
 */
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

/** Encode framed text (usually HOLA or HEY) to Int16 PCM (base64). */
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
  return {
    ok: true,
    sampleRate: encoded.sampleRate,
    durationMs: encoded.durationMs,
    pcmBase64: buf.toString("base64"),
    layout: encoded.layout,
    tonesHz: [...mfsk.FSK_TONES_HZ],
    baud: mfsk.FSK_BAUD,
    note: "4-tone MFSK (not Morse). Host plays PCM; trust is still verify_hola.",
  };
}

/** Decode Int16 PCM (base64) to framed text / HOLA. */
export function decodeMfskPcm(args = {}) {
  const mfsk = loadMfsk();
  const b64 = String(args.pcmBase64 || args.pcm || "").trim();
  if (!b64) return { ok: false, error: "pcmBase64 is required (Int16 LE PCM)" };
  const buf = Buffer.from(b64, "base64");
  if (buf.byteLength < 16 || buf.byteLength % 2 !== 0) {
    return { ok: false, error: "pcmBase64 must be even-length Int16 LE bytes" };
  }
  const samples = new Int16Array(
    buf.buffer,
    buf.byteOffset,
    buf.byteLength / 2
  );
  const sampleRate = Number(args.sampleRate) || mfsk.FSK_SAMPLE_RATE;
  const opts =
    args.sofOffset != null ? { sofOffset: Number(args.sofOffset) } : undefined;
  const framed = mfsk.decodePcmToFramedText(samples, sampleRate, opts);
  const hola = mfsk.decodePcmToHola(samples, sampleRate, opts);
  return {
    ok: true,
    text: framed.text,
    hola: hola.hola,
    sampleRate,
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
