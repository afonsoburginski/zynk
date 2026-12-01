"""Hermes on_session_end hook: distil durable facts from new user messages into holographic memory.

Why: Hermes' built-in auto-extract matches English phrases only ("I prefer", "we decided"), so a
user who writes in another language never gets facts stored. This hook asks an auxiliary model
(task ``memory_distill``; route it in config under ``auxiliary.memory_distill``) to extract facts
in any language and store them in English, the language retrieval works best in.

Wire: the shell hook passes Hermes' JSON payload on stdin; this script answers immediately and does
the work in a detached child so the turn never waits on it.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import sys
import time
from pathlib import Path

HOME = Path(os.environ.get("HERMES_HOME", Path.home() / ".hermes"))
STATE = HOME / "hooks" / "memory_distill.state.json"
LOG = HOME / "logs" / "memory-distill.log"
LOCK = HOME / "hooks" / "memory_distill.lock"
MIN_NEW_CHARS = 40
MAX_INPUT_CHARS = 6000
MAX_FACTS = 8
CATEGORIES = {"user_pref", "project", "tool", "general"}

# Values that must never become memory, whatever the model returns.
SENSITIVE = [
    re.compile(p, re.I)
    for p in (
        r"\b(sk|pk|rk|ghp|gho|xox[abpr])[-_][A-Za-z0-9_-]{12,}",
        r"\bAKIA[0-9A-Z]{16}\b",
        r"bearer\s+[A-Za-z0-9._-]{16,}",
        r"[\w.+-]+@[\w-]+\.[\w.]+",
        r"\b(?:\+?\d[\s-]?){10,}\b",
        # A credential word followed by a value. The bare word stays allowed: "the project rotates JWT
        # tokens daily" is a fact worth keeping in a coding agent's memory.
        r"\b(password|passwd|senha|secret|token|api[_ -]?key)\s*[:=]\s*\S+",
        r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b",  # CPF
        r"\b\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}\b",  # CNPJ
        r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b",  # IBAN
    )
]

INSTRUCTIONS = """You extract durable memory about a user from their chat messages with a coding agent.
Return ONLY a JSON array (no prose) of at most 8 objects: {"fact": string, "category": "user_pref"|"project"|"tool"|"general"}.
Rules:
- Keep only facts that stay true across sessions: preferences, working style, decisions, constraints, project conventions, tools they use.
- When a fact belongs to a specific project, name it (the project directory is given first).
- Write every fact in English, self-contained (no "this", "it" without a referent), under 200 characters, third person ("The user prefers ...").
- Skip one-off task requests, questions, greetings, and anything already obvious from the task itself.
- Never include secrets, credentials, contact details, financial or health data.
- Return [] when nothing qualifies."""


def log(msg: str) -> None:
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a") as f:
        f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}\n")


def load_state() -> dict:
    try:
        return json.loads(STATE.read_text())
    except Exception:
        return {}


def save_state(state: dict) -> None:
    STATE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    tmp.replace(STATE)


def new_user_text(session_id: str, after_id: int) -> tuple[str, int]:
    db = sqlite3.connect(f"file:{HOME / 'state.db'}?mode=ro", uri=True, timeout=5)
    rows = db.execute(
        "SELECT id, content FROM messages WHERE session_id = ? AND role = 'user' AND id > ? "
        "AND COALESCE(_compressed_summary, 0) = 0 AND COALESCE(display_kind, '') != 'hidden' ORDER BY id",
        (session_id, after_id),
    ).fetchall()
    db.close()
    last = rows[-1][0] if rows else after_id
    parts = [r[1] for r in rows if isinstance(r[1], str) and len(r[1].strip()) >= 8]
    return "\n---\n".join(parts)[-MAX_INPUT_CHARS:], last


def parse_facts(raw: str) -> list[dict]:
    match = re.search(r"\[.*\]", raw, re.S)
    if not match:
        return []
    try:
        items = json.loads(match.group(0))
    except json.JSONDecodeError:
        return []
    out = []
    for item in items[:MAX_FACTS]:
        if not isinstance(item, dict):
            continue
        fact = str(item.get("fact", "")).strip()
        category = item.get("category") if item.get("category") in CATEGORIES else "general"
        if 12 <= len(fact) <= 300 and not any(p.search(fact) for p in SENSITIVE):
            out.append({"fact": fact, "category": category})
    return out


def distill(session_id: str, cwd: str = "") -> None:
    sys.path.insert(0, os.environ.get("HERMES_PYTHON_SRC_ROOT", str(HOME / "hermes-agent")))
    import hermes_bootstrap

    hermes_bootstrap.harden_import_path()
    # Same credential source as the gateway: provider keys live in $HERMES_HOME/.env.
    from hermes_cli.env_loader import load_hermes_dotenv

    load_hermes_dotenv(hermes_home=HOME)
    from agent.oneshot import run_oneshot
    from plugins.memory.holographic.store import MemoryStore

    state = load_state()
    text, last_id = new_user_text(session_id, int(state.get(session_id, 0)))
    if len(text) < MIN_NEW_CHARS:
        state[session_id] = last_id
        save_state(state)
        return
    project = f"Project directory: {cwd}\n\n" if cwd else ""
    raw = run_oneshot(
        instructions=INSTRUCTIONS, user_input=project + text, task="memory_distill", max_tokens=700, temperature=0.0, timeout=90
    )
    facts = parse_facts(raw)
    store = MemoryStore(HOME / "memory_store.db")
    for f in facts:
        store.add_fact(f["fact"], category=f["category"], tags="distilled")
    state[session_id] = last_id
    save_state(state)
    log(f"session={session_id} chars={len(text)} facts={len(facts)}")


def main() -> None:
    if len(sys.argv) > 2 and sys.argv[1] == "--worker":
        session_id = sys.argv[2]
        cwd = sys.argv[3] if len(sys.argv) > 3 else ""
        try:
            fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            # Stale lock from a crashed worker older than 5 minutes is reclaimed.
            if time.time() - LOCK.stat().st_mtime < 300:
                return
            LOCK.unlink(missing_ok=True)
            fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        try:
            distill(session_id, cwd)
        except Exception as exc:  # noqa: BLE001 - a hook must never break the agent
            log(f"session={session_id} error={exc!r}")
        finally:
            os.close(fd)
            LOCK.unlink(missing_ok=True)
        return

    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError:
        payload = {}
    session_id = str(payload.get("session_id") or "")
    if session_id and re.fullmatch(r"[A-Za-z0-9_.:-]{1,80}", session_id):
        import subprocess

        subprocess.Popen(
            [sys.executable, os.path.abspath(__file__), "--worker", session_id, str(payload.get("cwd") or "")],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
    print("{}")


if __name__ == "__main__":
    main()
