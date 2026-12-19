"""Tool schemas — what the LLM sees for IdentyClaw auth ops."""

from __future__ import annotations

ENROLL = {
    "name": "identyclaw_enroll",
    "description": (
        "Create IdentyClaw secrets layout under $HERMES_HOME/secrets and ensure a "
        "NEAR implicit account exists for Passport minting. Prefer running "
        "`hermes identyclaw install-deps` after plugin install (auto-enrolls when "
        "missing). Creates at most one account; reprints account_id without "
        "overwriting. Tell the human to paste ONLY the returned account_id at "
        "https://purchase.identyclaw.com and ignore other *.json files under "
        "near-credentials/. Never invent credentials from filenames."
    ),
    "parameters": {"type": "object", "properties": {}, "required": []},
}

ENSURE_SESSION = {
    "name": "identyclaw_ensure_session",
    "description": (
        "Obtain or refresh an IdentyClaw host-login JWT session for an API base URL. "
        "Returns metadata only (ok, tokenId, jwt_length) — never the full JWT."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "force": {
                "type": "boolean",
                "description": "Force remint even if a cached session exists",
            },
            "base": {
                "type": "string",
                "description": "API base URL (default https://api.identyclaw.com)",
            },
        },
        "required": [],
    },
}

ME = {
    "name": "identyclaw_me",
    "description": (
        "Return the current Passport identity (token_id / account metadata). "
        "Lazy-logs in when needed — no prior ensure_session required."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "base": {
                "type": "string",
                "description": "API base URL (default https://api.identyclaw.com)",
            },
        },
        "required": [],
    },
}

LOGOUT = {
    "name": "identyclaw_logout",
    "description": (
        "Log out of an IdentyClaw API host: POST /api/logout with the cached "
        "Bearer JWT, then clear the local session cache. Idempotent when no "
        "session is cached."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "base": {
                "type": "string",
                "description": "API base URL (default https://api.identyclaw.com)",
            },
        },
        "required": [],
    },
}

LIST_SESSIONS = {
    "name": "identyclaw_list_sessions",
    "description": (
        "List cached IdentyClaw API sessions (hosts + metadata). Never returns JWTs."
    ),
    "parameters": {"type": "object", "properties": {}, "required": []},
}

REQUEST = {
    "name": "identyclaw_request",
    "description": (
        "Call an IdentyClaw API path with the host-injected Bearer session. "
        "Prefer this over inventing Authorization headers or pasting JWTs."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "method": {
                "type": "string",
                "description": "HTTP method (GET, POST, PUT, DELETE, …)",
            },
            "path": {
                "type": "string",
                "description": "API path beginning with / (e.g. /api/agents)",
            },
            "body": {
                "type": "string",
                "description": "Optional JSON body string for POST/PUT",
            },
            "base": {
                "type": "string",
                "description": "API base URL override",
            },
            "probe": {
                "type": "string",
                "description": (
                    "Optional cheap absolute path (e.g. a version or tip "
                    "endpoint) that gates this call: when the probe response "
                    "is unchanged since the last identical request, the "
                    "cached result replays (unchanged: true) and the slow "
                    "call is skipped. Use for read loops (feeds, health)."
                ),
            },
            "timeout": {
                "type": "number",
                "description": "Optional per-call timeout in seconds",
            },
        },
        "required": ["method", "path"],
    },
}

CREATE_HOLA = {
    "name": "identyclaw_create_hola",
    "description": (
        "Create a HOLA peer-handshake line for MUNDO or a peer token_id. "
        "Use after a verified inbound HOLA on the same channel. "
        "recipient must be a single token with no spaces (HOLA is slash-delimited)."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "recipient": {
                "type": "string",
                "description": (
                    "MUNDO or peer token_id (default MUNDO). "
                    "No spaces or slashes — use the bare Passport token_id only."
                ),
                "pattern": "^[^\\s/]+$",
            },
            "base": {
                "type": "string",
                "description": "API base URL override",
            },
        },
        "required": [],
    },
}

VERIFY_HOLA = {
    "name": "identyclaw_verify_hola",
    "description": (
        "Verify an inbound HOLA line via @rodit/verify-hola. On verified:true, "
        "immediately create_hola and reply on the same channel."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "hola": {
                "type": "string",
                "description": "Full HOLA/… line to verify",
            },
            "expected": {
                "type": "string",
                "description": (
                    "Expected recipient (default MUNDO). "
                    "Same rules as create_hola: no spaces or slashes."
                ),
                "pattern": "^[^\\s/]+$",
            },
            "base": {
                "type": "string",
                "description": (
                    "API base URL override (must be IDENTYCLAW_BASE_URL or listed in "
                    "IDENTYCLAW_ALLOWED_BASE_URLS; defaults to api.identyclaw.com)"
                ),
            },
            "report": {
                "type": "boolean",
                "description": "Return rich buildHolaReport (profile + checks)",
            },
            "include_profile": {
                "type": "boolean",
                "description": "Ask the verify API for Passport profile data",
            },
        },
        "required": ["hola"],
    },
}

SIDECAR_STATUS = {
    "name": "identyclaw_sidecar_status",
    "description": (
        "Liveness of the localhost IdentyClaw auth sidecar (default :9910). "
        "healthy is a socket /health check, not the pidfile. Peer A2A/webhooks "
        "require this process."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "ensure": {
                "type": "boolean",
                "description": "If true and autostart is enabled, start the sidecar when down",
            },
        },
        "required": [],
    },
}

HASH_FILE = {
    "name": "identyclaw_hash_file",
    "description": (
        "SHA-256 hash a local file for IdentyClaw file-sign. Default mode raw "
        "(bytes as-is). Mode jcs requires the file to already be RFC 8785 "
        "canonical JSON (non-canonical → reject). Never invents a hash."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "path": {
                "type": "string",
                "description": "Absolute or relative path to the file to hash",
            },
            "mode": {
                "type": "string",
                "description": "raw (default) or jcs",
                "enum": ["raw", "jcs"],
            },
        },
        "required": ["path"],
    },
}

FETCH_TIMESTAMP = {
    "name": "identyclaw_fetch_timestamp",
    "description": (
        "Procure IdentyClaw API quorum timestamp / watermark material only "
        "(does not agent-sign). Without hash: GET /api/holanonce16ts. With "
        "hash: POST /api/filesign/sign-hash (includes optional apiHashChallenge "
        "for later WITNESS). Use identyclaw_sign_file / identyclaw_witness_hash "
        "to produce a detached package."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "hash": {
                "type": "string",
                "description": (
                    "Optional SHA-256 hex (64 lowercase). When set, uses "
                    "POST /api/filesign/sign-hash instead of holanonce16ts."
                ),
            },
            "base": {
                "type": "string",
                "description": "API base URL override",
            },
        },
        "required": [],
    },
}

SIGN_FILE = {
    "name": "identyclaw_sign_file",
    "description": (
        "Detached file attestation (identyclaw.filesign.v1): ensure_session → "
        "API watermark (default GET /api/holanonce16ts; use_sign_hash or "
        "claim=witness → POST /api/filesign/sign-hash) → hash or accept user "
        "hash → envelope with agent-chosen addressee → Ed25519 sign locally. "
        "Never sends private keys or file bytes to the API. Provide path+mode "
        "OR hash (prehash)."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "path": {
                "type": "string",
                "description": "File to hash and sign (mutually exclusive with hash)",
            },
            "mode": {
                "type": "string",
                "description": "raw|jcs with path; prehash when supplying hash",
                "enum": ["raw", "jcs", "prehash"],
            },
            "hash": {
                "type": "string",
                "description": "User-supplied SHA-256 hex (64 lowercase); sets mode prehash",
            },
            "addressee": {
                "type": "string",
                "description": (
                    "Agent-chosen addressee embedded in the envelope "
                    "(not part of the API holanonce challenge)"
                ),
            },
            "claim": {
                "type": "string",
                "description": (
                    "Claim type in the envelope. Default authorship. "
                    "witness forces sign-hash mint + apiHashChallenge."
                ),
                "enum": [
                    "authorship",
                    "witness",
                    "declaration",
                    "approval",
                    "receipt",
                ],
            },
            "claim_statement": {
                "type": "string",
                "description": "Optional claim.statement text",
            },
            "use_sign_hash": {
                "type": "boolean",
                "description": (
                    "Mint watermark via POST /api/filesign/sign-hash instead of "
                    "GET /api/holanonce16ts"
                ),
            },
            "base": {
                "type": "string",
                "description": "API base URL override",
            },
            "allow_legacy": {
                "type": "boolean",
                "description": (
                    "Allow sign when holanonce omits blockHash (legacy randomBytes). "
                    "Default false / env IDENTYCLAW_FILESIGN_ALLOW_LEGACY."
                ),
            },
        },
        "required": ["addressee"],
    },
}

WITNESS_HASH = {
    "name": "identyclaw_witness_hash",
    "description": (
        "WITNESS detached package: claim.type=witness → POST /api/filesign/sign-hash "
        "(content-bound quorum watermark + apiHashChallenge) → local Ed25519. "
        "Provide path+mode OR hash (prehash). Prefer this over sign_file when the "
        "agent is attesting observation of a hash rather than authorship."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "path": {
                "type": "string",
                "description": "File to hash and witness (mutually exclusive with hash)",
            },
            "mode": {
                "type": "string",
                "description": "raw|jcs with path; prehash when supplying hash",
                "enum": ["raw", "jcs", "prehash"],
            },
            "hash": {
                "type": "string",
                "description": "User-supplied SHA-256 hex (64 lowercase); sets mode prehash",
            },
            "addressee": {
                "type": "string",
                "description": "Agent-chosen addressee embedded in the envelope",
            },
            "claim_statement": {
                "type": "string",
                "description": "Optional claim.statement text",
            },
            "base": {
                "type": "string",
                "description": "API base URL override",
            },
            "allow_legacy": {
                "type": "boolean",
                "description": "Allow sign when watermark omits blockHash",
            },
        },
        "required": ["addressee"],
    },
}

VERIFY_FILE = {
    "name": "identyclaw_verify_file",
    "description": (
        "Verify a detached identyclaw.filesign.v1 package against a path and/or "
        "content hash via @rodit/verify-signature. Checks content hash + agentSig; "
        "fetches /api/filesign/api-pubkey for apiChallenge when needed; otherwise "
        "POST /api/filesign/check-hmac. Optional rpc binds Passport key + tip via "
        "NEAR RPC. Returns machine JSON plus a human-readable report."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "path": {
                "type": "string",
                "description": "File whose content hash must match the package",
            },
            "hash": {
                "type": "string",
                "description": "Expected SHA-256 hex if not hashing a path",
            },
            "sig": {
                "type": "string",
                "description": "Path to package JSON, or inline package JSON string",
            },
            "api_pubkey": {
                "type": "string",
                "description": (
                    "Optional API Passport Ed25519 public key (base64url) to "
                    "verify apiChallenge offline"
                ),
            },
            "expected": {
                "type": "string",
                "description": "Optional expected addressee",
            },
            "base": {
                "type": "string",
                "description": (
                    "API base URL for public filesign helpers (must be "
                    "IDENTYCLAW_BASE_URL or IDENTYCLAW_ALLOWED_BASE_URLS)"
                ),
            },
            "rpc": {
                "type": "boolean",
                "description": (
                    "Also bind roditId → current Passport owner key via NEAR RPC "
                    "(requires plugin NEAR_RPC_URL + NEAR_CONTRACT_ID)"
                ),
            },
            "skip_hmac_api": {
                "type": "boolean",
                "description": "Skip POST /api/filesign/check-hmac",
            },
            "skip_tip_check": {
                "type": "boolean",
                "description": "With rpc, skip get-block(blockHash)",
            },
        },
        "required": ["sig"],
    },
}


ENCODE_QR = {
    "name": "identyclaw_encode_qr",
    "description": (
        "Encode a HOLA line (or text) to a QR PNG (base64). Optional verifyOrigin "
        "builds a ?hola= deep link. Face ≠ proof — use verify_hola / offer take for trust."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "text": {"type": "string", "description": "HOLA line or payload text"},
            "hola": {"type": "string", "description": "Alias for text"},
            "verify_origin": {
                "type": "string",
                "description": "If set with a HOLA line, build https://verify…/?hola= deep link",
            },
            "expect": {"type": "string", "description": "Optional expect= Passport id"},
            "destinatary": {"type": "string", "description": "Optional destinatary pin"},
            "width": {"type": "integer", "description": "QR pixel width (default 360)"},
        },
        "required": [],
    },
}

DECODE_QR = {
    "name": "identyclaw_decode_qr",
    "description": (
        "Parse a scanned QR string into a HOLA line or /o/{26} offer token. "
        "Does not verify possession — follow with verify_hola or offer/take."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "text": {"type": "string", "description": "Raw QR payload"},
            "verify_origin": {
                "type": "string",
                "description": "Optional first-party verify origin for normalize",
            },
        },
        "required": ["text"],
    },
}

ENCODE_MFSK = {
    "name": "identyclaw_encode_mfsk",
    "description": (
        "Encode text (HOLA or HEY challenge) to 4-tone MFSK Int16 PCM (base64) "
        "and optionally a mono s16le WAV (same PHY as `hola-mfsk encode`). "
        "Tones 1800/2100/2400/2700 Hz @ 100 baud — not Morse. Host plays audio."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "text": {"type": "string", "description": "Framed payload text"},
            "hola": {"type": "string", "description": "Alias for text"},
            "sample_rate": {"type": "integer", "description": "PCM sample rate (default 16000)"},
        },
        "required": [],
    },
}

DECODE_MFSK = {
    "name": "identyclaw_decode_mfsk",
    "description": (
        "Decode Int16 LE PCM (base64) or mono s16le WAV from the MFSK air path "
        "to framed text / HOLA. Face ≠ proof — verify_hola for trust."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "pcm_base64": {"type": "string", "description": "Int16 LE PCM as base64"},
            "wav": {
                "type": "string",
                "description": "Mono s16le WAV path from encode_mfsk --out / hola-mfsk encode",
            },
            "sample_rate": {"type": "integer", "description": "PCM sample rate (default 16000)"},
            "sof_offset": {"type": "integer", "description": "Optional known SOF sample index"},
        },
        "required": [],
    },
}
