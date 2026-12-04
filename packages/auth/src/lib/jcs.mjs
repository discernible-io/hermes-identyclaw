/**
 * Re-export JCS helpers from @rodit/sign-file (kept for stable import paths).
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { canonicalize, parseCanonicalJson } = require("@rodit/sign-file");

export { canonicalize, parseCanonicalJson };
