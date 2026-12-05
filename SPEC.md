# Spec: Live session delivery mode

Review page with the routing diagram: https://claude.ai/artifact/EVEx8cqBee5YkuUSUc8QKQ (2026-10-26).
This file is the canonical version; it records the decisions as implemented.

## Goal

A site in **Live session** mode sends each new annotation as a channel message into one Claude Code
session the user picks in the popup, instead of every session of the project. The mode is exclusive
with **Background agent** (formerly "Automatic mode").

## Acceptance criteria

1. Popup → *This site* → *New annotations go to*: **Off · Live session · Background agent**. A stored
   `autoDispatch: true` reads as Background agent. Check: `apps/extension/e2e/popup.spec.ts`.
2. Live session lists the running channel sessions of the page's project (name from `/rename`,
   idle/busy, PID). Check: e2e with two stand-in sessions registered over `GET /events?clientPid=`.
3. A Live session annotation reaches only the chosen session through the channel. Check:
   `packages/claude-plugin/test/plugin.test.ts`, two stdio servers with different `UI_ANNOTATE_CLIENT_PID`.
4. The chosen session is gone and exactly one session of the project is live: the site and its
   waiting annotations move to it. None or several: the annotation stays pending with a note in the
   thread. Check: `domain.test.ts`, `live-clients.test.ts`, e2e.
5. No acknowledge, reply, resolve or dismiss within 60 s: one note in the thread about the missing
   `--dangerously-load-development-channels`. Check: `live-clients.test.ts` with a short timeout.
6. Hooks show a Live session annotation and block Stop only in the chosen session; Background agent
   annotations are hidden from hooks and channel until the run ends with the annotation still open.
   Check: `hooks/run.test.ts`, `dispatch.test.ts`.
7. `pnpm build && pnpm test && pnpm typecheck && pnpm e2e && pnpm e2e:firefox` pass.

## Decisions

| Fork | Decision | Reason |
|---|---|---|
| Choosing the session | List of live sessions in the popup | Shows what actually runs; no env label to remember |
| Session key | PID of `claude`: `process.ppid` of the stdio server, `CLAUDE_PID` in hooks | Same in MCP and hooks, survives `/clear`; `CLAUDE_CODE_SESSION_ID` of an MCP server goes stale after `/clear` |
| Name and state | `~/.claude/sessions/<pid>.json`, every field optional | Undocumented file; a changed format only loses the label |
| Liveness | Open event stream `GET /events?clientPid=&cwd=&entrypoint=` | The stdio server holds it while `claude` runs; no heartbeat, no PID probing (PID reuse cannot fake a live session) |
| Restart of `claude` | Move to the only live session of the project, on create and whenever a session connects or disconnects | No click after a restart; with several sessions the choice is ambiguous |
| No session | Annotation waits pending; hooks of the session that takes it over show it | No re-push through the channel, no fallback to a background run |
| Channel flag missing | One thread note after 60 s without reaction | The server cannot detect the flag: `initialize` is identical, messages drop silently |
| Hooks in Live session | Digest and Stop only in the chosen session; others get a count line | Otherwise a second session takes the work through Stop |
| Background agent | Hidden from hooks and channel; open after the run (failure, question, no root) → `delivery` becomes `off` | Removes double work; the leftovers return to the project's sessions |
| Where the mode lives | Site setting in the extension; `delivery` stored per annotation inside the `data` JSON column | Same pattern as `dispatch`; old rows read as `off`, no migration |
| Off | Unchanged: channel and hooks in every session of the project | Compatibility |

## Contract

- `Delivery` (`packages/protocol/src/schema.ts`): `{mode:"off"} | {mode:"session", clientPid} | {mode:"background", agent, delaySeconds}`.
- `AnnotationInput.delivery` (nullable); `dispatch` stays as the API level 4 input and maps to background.
- `Annotation.delivery`, default `off` for events of an older daemon.
- `LiveClient`: `pid, cwd, name, status, entrypoint, connectedAt`; `LIMITS.liveClients = 32`.
- `API_LEVEL = 5`, `SERVER_API_LEVEL = 5`, extension `0.1.10`.
- Routes: `GET /sessions/:id/clients`; `GET /events` takes `clientPid`, `cwd`, `entrypoint`.

## Out of scope

- Codex and Cursor in Live session mode (no channels).
- Re-pushing waiting annotations through the channel; fallback to a background run.
- The cross-session inbox socket (`CLAUDE_CODE_MESSAGING_SOCKET`): undocumented wire format.
- Filtering `get_pending` / `watch_annotations` by target: an explicit pull sees everything.

## Risks

| Risk | Breaks | Guard |
|---|---|---|
| Channels change (research preview) | Live session delivery | Ack note in the thread; hooks still deliver |
| `@modelcontextprotocol/sdk` v2 (MCP 2026-07-28) | Channel no longer registered | Stay on SDK 1.x; AGENTS.md pitfall |
| Session file format changes | Name and state in the popup | Fallback to folder, start time, PID |
| Daemon of API level 4 with this extension | `delivery` ignored | Popup reports an outdated server; the MCP launcher replaces it |
