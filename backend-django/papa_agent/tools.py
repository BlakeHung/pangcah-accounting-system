"""ACP tool definitions for PAPA Discord split agent.

These tools are designed to be exposed to Claude Code (via MCP) so the Agent can
read/write pangcah accounting data without inventing its own data model.

Each tool wraps an existing Django REST endpoint or (for render_summary_png) a
new view defined in this package.

Spike scope: stub implementations + JSON Schema definitions. Wiring to an MCP
server happens in spike day 1. Not yet exposed in `urls.py`.
"""

from typing import Any, Optional

# ---------------------------------------------------------------------------
# Tool JSON Schemas — consumed by Claude Code via MCP tool registration
# ---------------------------------------------------------------------------

TOOL_CREATE_EXPENSE = {
    "name": "pangcah_create_expense",
    "description": (
        "Create a new expense record for a Pangcah family event. Returns "
        "the created expense's id, which must be passed to subsequent split "
        "tools. Does NOT calculate splits — use pangcah_split_expense for that."
    ),
    "input_schema": {
        "type": "object",
        "required": ["event_id", "amount", "category", "description", "payer_user_id", "date"],
        "properties": {
            "event_id": {"type": "integer", "description": "Target event (must have agent user in event.managers)"},
            "amount": {"type": "number", "description": "Total amount in NTD. Must be > 0 and <= 999_999_999.99"},
            "category": {
                "type": "string",
                "enum": ["Drinks", "Food", "Transport", "Ceremony", "Other"],
                "description": "Map Pangcah vocabulary: 公酒/米酒→Drinks, 山豬肉/便當→Food, 車錢→Transport, 祭典→Ceremony, 其餘→Other",
            },
            "description": {"type": "string", "description": "Free-text description. Preserve original Pangcah phrasing."},
            "payer_user_id": {"type": "integer", "description": "User who paid out-of-pocket (代墊人)"},
            "date": {"type": "string", "format": "date", "description": "ISO 8601 date (YYYY-MM-DD)"},
            "source_note": {
                "type": "string",
                "default": "agent/discord-bot",
                "description": "Audit trail — written to expense.notes.source",
            },
        },
    },
}

TOOL_SPLIT_EXPENSE = {
    "name": "pangcah_split_expense",
    "description": (
        "Trigger expense split calculation. If `custom_splits` is provided, "
        "calls /adjust_splits (supports per-participant FIXED/RATIO/AVERAGE). "
        "If omitted, calls /auto_split (uniform AVERAGE across event participants). "
        "Agent MUST NOT calculate amounts itself — Django is source of truth."
    ),
    "input_schema": {
        "type": "object",
        "required": ["expense_id"],
        "properties": {
            "expense_id": {"type": "integer", "description": "From pangcah_create_expense response"},
            "custom_splits": {
                "type": "array",
                "description": (
                    "Optional. When the family used custom rules like 小孩半價 or "
                    "「阿公那桌每人 250」, provide per-participant rows. "
                    "Sum of calculated amounts must equal expense.amount within 0.01."
                ),
                "items": {
                    "type": "object",
                    "required": ["participant_id", "split_type", "split_value"],
                    "properties": {
                        "participant_id": {"type": "integer"},
                        "split_type": {
                            "type": "string",
                            "enum": ["AVERAGE", "RATIO", "FIXED"],
                            "description": "AVERAGE/RATIO: split_value is a fraction. FIXED: split_value is absolute NTD.",
                        },
                        "split_value": {"type": "number"},
                    },
                },
            },
        },
    },
}

TOOL_RENDER_SUMMARY_PNG = {
    "name": "pangcah_render_summary_png",
    "description": (
        "Render a single PNG summarizing the event's final split state. The "
        "image is designed to be pasted directly into a LINE family group "
        "for elders to read. Shows: 誰應付誰多少, 付款狀態, 活動名稱."
    ),
    "input_schema": {
        "type": "object",
        "required": ["event_id"],
        "properties": {
            "event_id": {"type": "integer"},
            "locale": {
                "type": "string",
                "enum": ["zh-Hant", "ami"],
                "default": "zh-Hant",
                "description": "ami = Amis language labels (future). MVP uses zh-Hant.",
            },
        },
    },
}

ALL_TOOLS = [TOOL_CREATE_EXPENSE, TOOL_SPLIT_EXPENSE, TOOL_RENDER_SUMMARY_PNG]


# ---------------------------------------------------------------------------
# Handlers — stubs. Spike day 2 fills these in by calling Django ORM directly
# (in-process MCP server) or via DRF (out-of-process).
# ---------------------------------------------------------------------------


def handle_create_expense(args: dict[str, Any]) -> dict[str, Any]:
    """Maps to POST /api/expenses/.

    Spike TODO (day 2):
    - Resolve event_id, validate agent user is in event.managers
    - Look up Category by name, fallback to Other
    - Create Expense with notes={"source": args.get("source_note", "agent/discord-bot")}
    - Return {"expense_id": int, "warnings": [...]}
    """
    raise NotImplementedError("Spike day 2 — wire to ExpenseViewSet.create()")


def handle_split_expense(args: dict[str, Any]) -> dict[str, Any]:
    """Maps to:
    - POST /api/expenses/{id}/adjust_splits/  (if custom_splits provided)
    - POST /api/expenses/{id}/auto_split/     (otherwise)

    See `apps/expenses/views.py:210` (adjust_splits) and `:301` (auto_split).

    Spike TODO (day 2):
    - Route based on presence of custom_splits
    - Bubble up Django validation errors verbatim (sum mismatch, missing participant)
    - Return {"splits": [...], "total": Decimal}
    """
    raise NotImplementedError("Spike day 2 — wire to ExpenseViewSet.{adjust_splits,auto_split}")


def handle_render_summary_png(args: dict[str, Any]) -> bytes:
    """Render event split summary as a single PNG suitable for LINE paste.

    Spike TODO (day 3):
    - Aggregate per-participant net balance from ExpenseSplit
    - Render with PIL or matplotlib (decide based on Railway dep size)
    - Image spec:
      - Title: event.name + date range
      - Rows: 族人 | 應付 | 應收 | 已付狀態
      - Footer: 由梅長蘇代記 · {timestamp}
    - 640x960 px (LINE chat-friendly portrait)
    - Return raw bytes (caller writes to Discord attachment)
    """
    raise NotImplementedError("Spike day 3 — PIL/matplotlib render")
