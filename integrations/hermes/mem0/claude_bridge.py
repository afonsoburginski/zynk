"""OpenAI-compatible endpoint that answers through Hermes' auxiliary client.

mem0's OSS SDK only speaks to an LLM through an OpenAI-style API key, while Hermes may reach its
models through other credentials (an OAuth login, a local server). The bridge lets mem0 extract facts
with whatever Hermes is configured to use: each ``/v1/chat/completions`` request becomes one
``call_llm`` on the auxiliary task ``mem0_extract``, so the model is chosen in Hermes config
(``auxiliary.mem0_extract``) and the credential never leaves Hermes. (The file keeps its historical
name.) Listens on loopback only, and since loopback is open to every local process, each request
must carry the key in ``$HERMES_HOME/mem0-bridge.key`` (written by ``zynk setup memory``, also set as the mem0
``api_key``). Run it with the Hermes interpreter (see ``claude-bridge.sh``).
"""

from __future__ import annotations

import hmac
import json
import os
import re
import sys
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOST = "127.0.0.1"
PORT = int(os.environ.get("ZYNK_MEM0_BRIDGE_PORT", "8765"))
TASK = "mem0_extract"
DEFAULT_MAX_TOKENS = 1500
REQUEST_TIMEOUT_SECONDS = 90
FENCE = re.compile(r"^```[a-zA-Z]*\n(.*)\n```$", re.S)
HERMES_HOME = Path(os.environ.get("HERMES_HOME", Path.home() / ".hermes"))
KEY_FILE = HERMES_HOME / "mem0-bridge.key"
# Extraction prompts are a few KB; anything far larger is not mem0.
MAX_BODY_BYTES = 1024 * 1024


def load_key() -> str | None:
    try:
        key = KEY_FILE.read_text().strip()
    except FileNotFoundError:
        return None
    return key or None


API_KEY = load_key()


def load_hermes():
    sys.path.insert(0, os.environ.get("HERMES_PYTHON_SRC_ROOT", str(HERMES_HOME / "hermes-agent")))
    import hermes_bootstrap

    hermes_bootstrap.harden_import_path()
    from hermes_cli.env_loader import load_hermes_dotenv

    load_hermes_dotenv(hermes_home=HERMES_HOME)
    from agent.auxiliary_client import call_llm, extract_content_or_reasoning

    return call_llm, extract_content_or_reasoning


CALL_LLM, EXTRACT = load_hermes()


def text_of(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(part.get("text", "") for part in content if isinstance(part, dict))
    return ""


def complete(body: dict) -> dict:
    messages = [{"role": m.get("role", "user"), "content": text_of(m.get("content"))} for m in body.get("messages", [])]
    if (body.get("response_format") or {}).get("type") == "json_object":
        messages.append({"role": "user", "content": "Answer with a single JSON object and nothing else."})
    response = CALL_LLM(
        task=TASK,
        messages=messages,
        max_tokens=body.get("max_tokens") or DEFAULT_MAX_TOKENS,
        temperature=body.get("temperature"),
        timeout=REQUEST_TIMEOUT_SECONDS,
    )
    text = (EXTRACT(response) or "").strip()
    match = FENCE.match(text)
    if match:
        text = match.group(1).strip()
    return {
        "id": f"chatcmpl-{uuid.uuid4().hex}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": body.get("model", TASK),
        "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
    }


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if self.path.rstrip("/").endswith("/models"):
            return self._send(200, {"object": "list", "data": [{"id": TASK, "object": "model"}]})
        if self.path == "/health":
            return self._send(200, {"ok": True})
        self._send(404, {"error": {"message": "not found"}})

    def _authorized(self) -> bool:
        if API_KEY is None:
            return True
        header = self.headers.get("Authorization", "")
        return hmac.compare_digest(header.encode(), f"Bearer {API_KEY}".encode())

    def do_POST(self) -> None:
        if not self.path.rstrip("/").endswith("/chat/completions"):
            return self._send(404, {"error": {"message": "not found"}})
        if not self._authorized():
            return self._send(401, {"error": {"message": "invalid api key"}})
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            return self._send(400, {"error": {"message": "invalid Content-Length"}})
        if length > MAX_BODY_BYTES:
            return self._send(413, {"error": {"message": "request too large"}})
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
            self._send(200, complete(body))
        except Exception as exc:  # mem0 retries on 5xx; the reason goes to the service log
            print(f"[mem0-bridge] {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
            self._send(502, {"error": {"message": f"{type(exc).__name__}: {exc}"}})

    def log_message(self, fmt: str, *args) -> None:
        pass


if __name__ == "__main__":
    if API_KEY is None:
        print(f"[mem0-bridge] WARNING: {KEY_FILE} missing, any local process can use this bridge; run zynk setup memory", file=sys.stderr, flush=True)
    print(f"[mem0-bridge] listening on http://{HOST}:{PORT}/v1 (task {TASK})", file=sys.stderr, flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
