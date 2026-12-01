---
name: zynk-memory
description: "Memory and retrieval (RAG) order: mem0 recall, past sessions, project notes, code index, code; what to store and what never to store."
version: 1.1.0
author: Zynk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [Memory, RAG, Retrieval, mem0, Context]
    related_skills: [zynk-dev-method]
---

# Memory and retrieval

## Sources, in the order to consult them

1. **mem0 automatic recall.** Relevant facts are injected before each answer. Read them first; they hold preferences, conventions and decisions from earlier sessions.
2. **`mem0_search`** when the recall did not cover the question (a project name, a tool, a past decision). Search by meaning, in English or the user's language.
3. **`session_search`** for "what did we do / decide last time": past conversations, summarized.
4. **Project knowledge sources** configured as MCP servers or skills (a documentation or notes index, a project wiki). Use the project's own index note first, never a full sweep.
5. **The code index (memo).** When the memo MCP server is registered (`zynk setup rag`), use `memo_list_keys` and `memo_get_value` to read the project's architecture, interfaces and recorded decisions before reading many files. The index can lag behind the code.
6. **The code.** It always wins: a note or memory that contradicts the code is wrong; fix or delete the memory (`mem0_update` / `mem0_delete`).

Stop as soon as the question is answered; retrieval is a means, not a ritual.

## What to store

mem0 extracts facts from each turn by itself. Use `mem0_add` only for an exact statement that must survive verbatim: a decision with its reason, a convention, a non-obvious fact about the environment ("service X runs on port Y because Z"). One fact per entry, self-contained, with the project name.

Never store secrets, tokens, passwords, personal contact data, financial or health data, or anything the repository or git history already records. Do not store progress of the current task; that belongs in the todo list.

## Built-in notes

`MEMORY.md` and `USER.md` are injected in every turn and are small: keep only rules that apply almost always. Everything else goes to mem0.

## Keeping memory clean

When recall surfaces a fact that is outdated, update or delete it in the same turn. Duplicates are merged by mem0; contradictions are not, so resolve them.
