#!/bin/sh
# Installs Zynk's Hermes integration: the method skills, and mem0 with a local store and Claude
# extraction. Idempotent: rerun after pulling. Hermes config edits (memory.provider, auxiliary
# routing) are documented in docs/HERMES_INTEGRATION.md and applied with `hermes config set`.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"

echo "skills -> $HERMES_HOME/skills/zynk"
mkdir -p "$HERMES_HOME/skills/zynk"
for skill in "$HERE"/skills/*/; do
  ln -sfn "${skill%/}" "$HERMES_HOME/skills/zynk/$(basename "$skill")"
done

echo "mem0 store (Qdrant) and embedder (Ollama, nomic-embed-text)"
docker compose -f "$HERE/mem0/docker-compose.yml" up -d
docker compose -f "$HERE/mem0/docker-compose.yml" exec -T ollama ollama pull nomic-embed-text >/dev/null

echo "mem0 Claude bridge as a user service"
if command -v systemctl >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  cat >"$HOME/.config/systemd/user/zynk-mem0-bridge.service" <<EOF
[Unit]
Description=Zynk mem0 Claude bridge (OpenAI-compatible endpoint over Hermes auxiliary client)
After=network.target

[Service]
ExecStart="$HERE/mem0/claude-bridge.sh"
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now zynk-mem0-bridge.service
else
  echo "no systemd: start $HERE/mem0/claude-bridge.sh with your service manager (launchd on macOS)"
fi

if [ ! -f "$HERMES_HOME/mem0.json" ]; then
  umask 077
  cp "$HERE/mem0/mem0.example.json" "$HERMES_HOME/mem0.json"
  echo "wrote $HERMES_HOME/mem0.json; set user_id there"
fi

# The bridge listens on loopback, which every local process can reach: a key keeps them from
# spending the Claude quota through it. mem0 sends it as its OpenAI api_key.
KEY_FILE="$HERMES_HOME/mem0-bridge.key"
if [ ! -s "$KEY_FILE" ]; then
  (umask 077 && od -An -N32 -tx1 /dev/urandom | tr -d ' \n' >"$KEY_FILE")
  echo "wrote $KEY_FILE"
fi
python3 - "$HERMES_HOME/mem0.json" "$KEY_FILE" <<'PY'
import json, sys
path, key_file = sys.argv[1], sys.argv[2]
config = json.load(open(path))
llm = config.setdefault("oss", {}).setdefault("llm", {}).setdefault("config", {})
key = open(key_file).read().strip()
if llm.get("api_key") != key:
    llm["api_key"] = key
    json.dump(config, open(path, "w"), indent=2)
    print(f"set the bridge key in {path}; restart zynk-mem0-bridge and the Hermes gateway to apply")
PY
grep -q '^MEM0_TELEMETRY=' "$HERMES_HOME/.env" 2>/dev/null || printf '\nMEM0_TELEMETRY=false\n' >>"$HERMES_HOME/.env"

hermes plugins install mem0 --yes-deps >/dev/null 2>&1 || true
hermes config set memory.provider mem0
hermes config set memory.nudge_interval 0
hermes pm install >/dev/null
echo "done: add the auxiliary routing from docs/HERMES_INTEGRATION.md if it is not in config.yaml yet"
