#!/usr/bin/env bash
# Vendor packages/common/sidecar_client.py into platform packages.
# Catalog sparse-checkout only includes packages/<name>, so runtime imports
# stay local (from .sidecar_client).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/packages/common/sidecar_client.py"
for dest in packages/webhooks packages/a2a; do
  cp "$SRC" "$ROOT/$dest/sidecar_client.py"
  echo "synced -> $dest/sidecar_client.py"
done
