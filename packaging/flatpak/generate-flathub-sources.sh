#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
OUT_DIR="packaging/flatpak"
TOOLS_DIR="/tmp/flathub-tools"

echo "=== 1. Preparando herramientas de flatpak-builder-tools ==="
if [ ! -d "$TOOLS_DIR" ]; then
  git clone --depth=1 https://github.com/flatpak/flatpak-builder-tools.git "$TOOLS_DIR"
fi

python3 -m venv /tmp/flathub-venv
source /tmp/flathub-venv/bin/activate
pip install --quiet --upgrade pip
pip install --quiet aiohttp tomlkit requests

echo "=== 2. Generando cargo-sources.json ==="
python3 "$TOOLS_DIR/cargo/flatpak-cargo-generator.py" \
  src-tauri/Cargo.lock \
  -o "$OUT_DIR/cargo-sources.json"

echo "=== 3. Generando node-sources.json ==="
pip install --quiet "$TOOLS_DIR/node"
flatpak-node-generator npm package-lock.json \
  -o "$OUT_DIR/node-sources.json"

deactivate
echo ""
echo "=== ¡Listo! Archivos generados en $OUT_DIR ==="
ls -lh "$OUT_DIR/cargo-sources.json" "$OUT_DIR/node-sources.json"
