# @rodit/sign-file

**Version:** 0.1.0 · **License:** AGPL-3.0-only · **Node:** >=20

Create IdentyClaw **`identyclaw.filesign.v1`** detached packages (local Ed25519 + holanonce watermark).

Part of the Hermes auth plugin today; intended to move into the
[rodit-sdk](https://github.com/discernible-io/rodit-sdk) monorepo next to
`@rodit/verify-signature`.

For verification (no Passport required), use [`@rodit/verify-signature`](https://github.com/discernible-io/rodit-sdk/tree/main/verify-signature).
Host Passport login uses `@rodit/rodit-auth-be` (`login_server`) — this package
does **not** mint JWTs.

## Library

```js
const { signFile, hashFile } = require("@rodit/sign-file");

const result = await signFile({
  path: "./doc.pdf",
  addressee: "PEERTOKENID",
  nearPrivateKey: process.env.NEAR_PRIVATE_KEY,
  roditId: "abcdefghijkl",
  jwt: process.env.IDENTYCLAW_JWT,
});
```

## CLI

```bash
npx @rodit/sign-file hash --path ./doc.pdf
npx @rodit/sign-file sign --path ./doc.pdf --addressee PEER \
  --near-private-key "$NEAR_PRIVATE_KEY" --rodit-id TOKEN --jwt "$JWT" \
  --out doc.filesign.json
```

## Migration to rodit-sdk

This directory is shaped like other `@rodit/*` packages (`lib/`, `bin/`,
`index.d.ts`, AGPL-3.0-only). Move with:

```bash
git mv sign-file ../rodit-sdk/sign-file
# then update repository.directory / homepage in package.json
```

## Not claimed

Not an X.509 / AdES / QES product. Agent hosts remain responsible for Passport
session (JWT) lifecycle.
