#!/bin/sh
# Installs Zynk, the agentic terminal for Hermes Agent, then runs `zynk setup`, which installs or
# updates Hermes Agent and the Zynk pack (process skills, long-term memory, code retrieval).
#
#   curl -fsSL https://raw.githubusercontent.com/afonsoburginski/zynk/main/install.sh | sh
#
# Environment:
#   ZYNK_SOURCE       npm or github (default: npm when the package is published there, else github)
#   ZYNK_VERSION      version to install: an npm version, or a git tag/branch with github (default: latest)
#   ZYNK_SETUP_ARGS   arguments for `zynk setup` (default: ask on the terminal, or --yes without one)
#   ZYNK_SKIP_SETUP   set to 1 to install only the CLI
set -eu

say() { printf '%s\n' "$*"; }
fail() {
  printf 'zynk install: %s\n' "$*" >&2
  exit 1
}

case "$(uname -s)" in
  Linux | Darwin) ;;
  *) fail "Zynk runs on Linux and macOS" ;;
esac
command -v curl >/dev/null 2>&1 || fail "curl is required"

BUN_INSTALL="${BUN_INSTALL:-$HOME/.bun}"
export BUN_INSTALL
PATH="$BUN_INSTALL/bin:$HOME/.local/bin:$PATH"
export PATH

if ! command -v bun >/dev/null 2>&1; then
  say "Installing Bun (https://bun.sh), which runs Zynk"
  curl -fsSL https://bun.sh/install | bash
  command -v bun >/dev/null 2>&1 || fail "Bun did not install; see https://bun.sh"
fi

REPO="afonsoburginski/zynk"
SOURCE="${ZYNK_SOURCE:-}"
if [ -z "$SOURCE" ]; then
  # npm when the package is there; otherwise straight from the GitHub repository.
  if curl -fsS -o /dev/null "https://registry.npmjs.org/zynk/${ZYNK_VERSION:-latest}" 2>/dev/null; then
    SOURCE=npm
  else
    SOURCE=github
  fi
fi
case "$SOURCE" in
  npm)
    say "Installing Zynk ${ZYNK_VERSION:-latest} from npm"
    bun add -g "zynk@${ZYNK_VERSION:-latest}"
    ;;
  github)
    say "Installing Zynk ${ZYNK_VERSION:-from the main branch} from github.com/$REPO"
    bun add -g --force "github:$REPO${ZYNK_VERSION:+#$ZYNK_VERSION}"
    ;;
  *) fail "ZYNK_SOURCE must be npm or github" ;;
esac

if [ "${ZYNK_SKIP_SETUP:-0}" != 1 ]; then
  if [ -n "${ZYNK_SETUP_ARGS:-}" ]; then
    # shellcheck disable=SC2086 # the arguments are meant to split
    zynk setup $ZYNK_SETUP_ARGS
  elif [ -t 1 ] && { : </dev/tty; } 2>/dev/null; then
    # Piped from curl, stdin is this script: read the answers from the terminal instead.
    zynk setup </dev/tty
  else
    zynk setup --yes
  fi
fi

say ""
say "Zynk is installed. Open a new terminal (or add $BUN_INSTALL/bin to PATH) and run: zynk"
