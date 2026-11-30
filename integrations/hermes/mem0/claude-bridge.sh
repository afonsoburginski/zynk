#!/bin/sh
# Runs the mem0 Claude bridge with the interpreter of the active Hermes install, read from the
# install's facts.json so a `hermes update` that swaps environments needs no change here.
set -eu
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
if [ -z "${HERMES_PYTHON:-}" ]; then
  for facts in "$HERMES_HOME"/installs/*/facts.json; do
    env_dir=$(sed -n 's/.*"environment": "\(.*\)".*/\1/p' "$facts" | head -n1)
    [ -x "$env_dir/bin/python" ] && HERMES_PYTHON="$env_dir/bin/python" && break
  done
fi
: "${HERMES_PYTHON:?no Hermes interpreter found; set HERMES_PYTHON}"
export HERMES_HOME
export PYTHONPATH="${HERMES_PYTHON_SRC_ROOT:-$HERMES_HOME/hermes-agent}${PYTHONPATH:+:$PYTHONPATH}"
exec "$HERMES_PYTHON" "$(dirname "$(readlink -f "$0")")/claude_bridge.py"
