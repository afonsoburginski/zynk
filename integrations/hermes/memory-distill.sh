#!/bin/sh
# Hermes shell hook entry: run the distiller with Hermes' own interpreter so its modules import.
HERMES_SRC="${HERMES_PYTHON_SRC_ROOT:-$HOME/.hermes/hermes-agent}"
PY="${HERMES_PYTHON:-python3}"
PYTHONPATH="$HERMES_SRC${PYTHONPATH:+:$PYTHONPATH}" exec "$PY" "$HOME/.hermes/hooks/memory_distill.py"
