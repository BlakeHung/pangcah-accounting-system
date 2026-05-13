# `papa_agent` — ACP tools for PAPA Discord split agent

This package exposes 3 tools to Claude Code via MCP so the bot can read/write
pangcah accounting state without inventing its own data model.

## Scope

- `tools.py` — JSON Schema definitions + handler stubs (NotImplementedError)
- Spike day 2 — wire handlers to existing `ExpenseViewSet` actions
- Spike day 3 — implement `render_summary_png` (PIL or matplotlib)

## Wiring

Tools are NOT yet registered in `urls.py` or any MCP server. Spike day 1 sets up
the MCP server scaffold; this package supplies the schemas + handlers it exposes.

## Tool → endpoint map

| Tool | Endpoint |
|---|---|
| `pangcah_create_expense` | `POST /api/expenses/` |
| `pangcah_split_expense` (custom) | `POST /api/expenses/{id}/adjust_splits/` |
| `pangcah_split_expense` (default) | `POST /api/expenses/{id}/auto_split/` |
| `pangcah_render_summary_png` | NEW — defined here, day 3 |

## Permission model

Tools call Django endpoints as a service account with `role=USER`. Spike fixture
setup adds this user to `event.managers` for any event the agent operates on.
This avoids running everything as superuser while keeping spike scope tight.

See `docs/papa-discord-spike/README.md` for full context.
