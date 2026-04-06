pub mod audit;
pub mod schema;
pub mod tauri_sync;
pub mod validate;

use serde_json::{json, Value};

use crate::security::path_masking::PathMaskingRegistry;

/// A single MCP tool definition returned by `tools/list`.
pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "get_schema_blueprint",
            "description": "Read Django model files and return structured field descriptors for a given module (expenses, events, users). Optionally includes Pangcah cultural labels.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "module": {
                        "type": "string",
                        "enum": ["expenses", "events", "users"],
                        "description": "Django app module to read"
                    },
                    "include_pangcah_labels": {
                        "type": "boolean",
                        "description": "Whether to include Pangcah cultural labels for model names",
                        "default": false
                    }
                },
                "required": ["module"]
            }
        }),
        json!({
            "name": "sync_tauri_events",
            "description": "Synchronize Tauri IPC events between Rust backend and React frontend. Generates emit code, React hooks, and TypeScript type definitions.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "event_id": {
                        "type": "string",
                        "description": "Identifier for the event to sync"
                    },
                    "direction": {
                        "type": "string",
                        "enum": ["rust-to-react", "react-to-rust", "bidirectional"],
                        "description": "Direction of the event synchronization"
                    }
                },
                "required": ["event_id", "direction"]
            }
        }),
        json!({
            "name": "validate_pipeline_data",
            "description": "Validate accounting pipeline data with HITL triggers for cultural events, large amounts, and historical edits. Supports elder mode with relaxed validation.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "payload": {
                        "type": "object",
                        "description": "The accounting data payload to validate",
                        "properties": {
                            "amount": { "type": "number" },
                            "type": { "type": "string", "enum": ["EXPENSE", "INCOME"] },
                            "description": { "type": "string" },
                            "event_type": { "type": "string" },
                            "is_historical_edit": { "type": "boolean" },
                            "elder_mode": { "type": "boolean" },
                            "splits": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "participant": { "type": "string" },
                                        "amount": { "type": "number" }
                                    }
                                }
                            }
                        },
                        "required": ["amount", "type"]
                    }
                },
                "required": ["payload"]
            }
        }),
        json!({
            "name": "audit_accounting_logic",
            "description": "Audit accounting logic for tribal fund compliance, ceremony cost splits, mutual aid balances, and family event splits. Read-only: flags issues without modifying data.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "expense_id": {
                        "type": "string",
                        "description": "The expense record ID to audit"
                    },
                    "splits": {
                        "type": "array",
                        "description": "Array of split records",
                        "items": {
                            "type": "object",
                            "properties": {
                                "participant": { "type": "string" },
                                "amount": { "type": "number" }
                            }
                        }
                    },
                    "total_amount": {
                        "type": "number",
                        "description": "Total expense amount"
                    },
                    "audit_type": {
                        "type": "string",
                        "enum": [
                            "TribalReserveFund",
                            "CeremonyCost",
                            "MutualAidBalance",
                            "FamilyEventSplit"
                        ],
                        "description": "Type of audit to perform"
                    }
                },
                "required": ["expense_id", "splits", "total_amount", "audit_type"]
            }
        }),
    ]
}

/// Dispatch a `tools/call` request to the correct handler.
pub fn dispatch_tool(
    name: &str,
    arguments: &Value,
    path_registry: &mut PathMaskingRegistry,
) -> Value {
    match name {
        "get_schema_blueprint" => schema::handle(arguments, path_registry),
        "sync_tauri_events" => tauri_sync::handle(arguments, path_registry),
        "validate_pipeline_data" => validate::handle(arguments),
        "audit_accounting_logic" => audit::handle(arguments),
        _ => json!({
            "content": [{
                "type": "text",
                "text": format!("Unknown tool: {}", name)
            }],
            "isError": true
        }),
    }
}
