#!/usr/bin/env bash
# OpenPack Studio gate：纯 TS，无 Rust/WASM 工具链
set -euo pipefail
cd "$(dirname "$0")/.."
echo "== engine logic tests =="; node scripts/web-logic-test.mjs && node scripts/engine-test.mjs && node scripts/domain-export-test.mjs
echo "== web build =="; (cd app-web && npm run build)
echo "GATE GREEN"
