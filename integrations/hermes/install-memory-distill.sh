#!/bin/sh
# Installs the memory distill hook into the active Hermes home. Idempotent.
set -eu
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="${HERMES_PYTHON:-$(sed -n 's/^exec \([^ ]*python[0-9.]*\).*/\1/p' "$HERMES_HOME/hermes-agent/.hermes/bin/hermes" | head -1)}"
[ -x "$PY" ] || { echo "Hermes python not found; set HERMES_PYTHON" >&2; exit 1; }
mkdir -p "$HERMES_HOME/hooks"
cp "$HERE/memory_distill.py" "$HERMES_HOME/hooks/memory_distill.py"
sed "s|PY=\"\${HERMES_PYTHON:-python3}\"|PY=\"\${HERMES_PYTHON:-$PY}\"|" "$HERE/memory-distill.sh" > "$HERMES_HOME/hooks/memory-distill.sh"
chmod +x "$HERMES_HOME/hooks/memory-distill.sh"
echo "installed hook scripts in $HERMES_HOME/hooks (python: $PY)"
