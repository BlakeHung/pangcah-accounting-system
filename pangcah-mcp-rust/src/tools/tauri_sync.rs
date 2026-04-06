use regex::Regex;
use serde_json::{json, Value};
use std::fs;

use crate::security::path_masking::PathMaskingRegistry;

/// Path to the Tauri main.rs containing existing commands.
const TAURI_MAIN_RS: &str = "/Users/blakehung/devProjects/pangcah-accounting-workspace/pangcah-accounting-system/frontend/src-tauri/src/main.rs";

/// Known existing Tauri commands (fallback if file read fails).
const KNOWN_COMMANDS: &[&str] = &["greet", "start_backend", "stop_backend", "get_app_version"];

/// Read the Tauri main.rs and extract `#[tauri::command]` function names.
fn discover_commands(path_registry: &mut PathMaskingRegistry) -> Vec<String> {
    let _virtual_id = path_registry.register(TAURI_MAIN_RS, "tauri-main");

    let content = match fs::read_to_string(TAURI_MAIN_RS) {
        Ok(c) => c,
        Err(_) => {
            return KNOWN_COMMANDS.iter().map(|s| s.to_string()).collect();
        }
    };

    let re = Regex::new(r"#\[tauri::command\]\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)").unwrap();
    let commands: Vec<String> = re.captures_iter(&content).map(|c| c[1].to_string()).collect();

    if commands.is_empty() {
        KNOWN_COMMANDS.iter().map(|s| s.to_string()).collect()
    } else {
        commands
    }
}

/// Generate Rust emit code for sending an event from the Tauri backend.
fn generate_rust_emit(event_id: &str) -> String {
    format!(
        r#"// Rust emit code for event: {event_id}
use tauri::Manager;

#[tauri::command]
async fn emit_{event_id}(window: tauri::Window, payload: serde_json::Value) -> Result<(), String> {{
    window
        .emit("{event_id}", &payload)
        .map_err(|e| format!("Failed to emit {event_id}: {{}}", e))?;
    Ok(())
}}"#,
        event_id = event_id
    )
}

/// Generate a React hook for listening to the event.
fn generate_react_hook(event_id: &str) -> String {
    let camel = to_camel_case(event_id);
    format!(
        r#"// React hook for event: {event_id}
import {{ useEffect, useState }} from 'react';
import {{ listen }} from '@tauri-apps/api/event';
import type {{ {type_name}Payload }} from './types';

export function use{type_name}() {{
  const [data, setData] = useState<{type_name}Payload | null>(null);

  useEffect(() => {{
    const unlisten = listen<{type_name}Payload>('{event_id}', (event) => {{
      setData(event.payload);
    }});

    return () => {{
      unlisten.then((fn_) => fn_());
    }};
  }}, []);

  return data;
}}"#,
        event_id = event_id,
        type_name = camel
    )
}

/// Generate TypeScript type definitions for the event payload.
fn generate_ts_types(event_id: &str) -> String {
    let camel = to_camel_case(event_id);
    format!(
        r#"// TypeScript types for event: {event_id}
export interface {type_name}Payload {{
  /** Unique event correlation ID */
  id: string;
  /** ISO-8601 timestamp */
  timestamp: string;
  /** Arbitrary event data */
  data: Record<string, unknown>;
}}

export type {type_name}Event = {{
  event: '{event_id}';
  payload: {type_name}Payload;
}};"#,
        event_id = event_id,
        type_name = camel
    )
}

/// Convert a snake_case or kebab-case identifier to PascalCase.
fn to_camel_case(s: &str) -> String {
    s.split(|c: char| c == '_' || c == '-')
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => {
                    let upper: String = first.to_uppercase().collect();
                    upper + &chars.collect::<String>()
                }
                None => String::new(),
            }
        })
        .collect()
}

/// Handle the `sync_tauri_events` tool call.
pub fn handle(args: &Value, path_registry: &mut PathMaskingRegistry) -> Value {
    let event_id = match args.get("event_id").and_then(|v| v.as_str()) {
        Some(id) => id,
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: event_id" }],
                "isError": true
            });
        }
    };

    let direction = match args.get("direction").and_then(|v| v.as_str()) {
        Some(d) => d,
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: direction" }],
                "isError": true
            });
        }
    };

    let valid_directions = ["rust-to-react", "react-to-rust", "bidirectional"];
    if !valid_directions.contains(&direction) {
        return json!({
            "content": [{ "type": "text", "text": format!("Invalid direction '{}'. Must be one of: rust-to-react, react-to-rust, bidirectional", direction) }],
            "isError": true
        });
    }

    let existing_commands = discover_commands(path_registry);

    let mut sections: Vec<String> = Vec::new();

    sections.push(format!(
        "=== Sync Tauri Events: {} (direction: {}) ===",
        event_id, direction
    ));
    sections.push(format!(
        "\nExisting Tauri commands: {}",
        existing_commands.join(", ")
    ));

    // Generate code based on direction
    match direction {
        "rust-to-react" | "bidirectional" => {
            sections.push("\n--- Rust Emit Code ---".into());
            sections.push(generate_rust_emit(event_id));
        }
        _ => {}
    }

    match direction {
        "react-to-rust" | "bidirectional" => {
            sections.push("\n--- React Listen Hook ---".into());
            sections.push(generate_react_hook(event_id));
        }
        _ => {}
    }

    // Always include the React hook for rust-to-react since it needs to listen
    if direction == "rust-to-react" {
        sections.push("\n--- React Listen Hook ---".into());
        sections.push(generate_react_hook(event_id));
    }

    // Always include TS types
    sections.push("\n--- TypeScript Types ---".into());
    sections.push(generate_ts_types(event_id));

    let full_text = sections.join("\n");
    let masked = path_registry.mask_output(&full_text);

    json!({
        "content": [{
            "type": "text",
            "text": masked
        }]
    })
}
