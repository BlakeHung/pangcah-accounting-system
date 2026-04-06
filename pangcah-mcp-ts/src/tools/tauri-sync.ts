/**
 * sync_tauri_events tool
 *
 * Reads the Tauri main.rs to identify existing commands, then generates
 * synchronization code snippets for Rust emit_all, React listeners,
 * and TypeScript payload interfaces.
 */

import { readFile } from "node:fs/promises";
import { PathMaskingRegistry } from "../security/path-masking.js";

// ─── Types ──────────────────────────────────────────────────────────

export interface TauriCommand {
  name: string;
  is_async: boolean;
  params: string[];
  return_type: string;
}

export interface GeneratedSnippet {
  language: string;
  label: string;
  code: string;
}

export interface TauriSyncResult {
  event_id: string;
  direction: string;
  existing_commands: TauriCommand[];
  generated_snippets: GeneratedSnippet[];
  source_ref: string;
}

// ─── Tauri command parser ────────────────────────────────────────────

/**
 * Parse #[tauri::command] annotated functions from main.rs
 */
function parseTauriCommands(content: string): TauriCommand[] {
  const commands: TauriCommand[] = [];

  // Match #[tauri::command] followed by fn definition
  const cmdRegex =
    /#\[tauri::command\]\s*\n\s*(?:async\s+)?fn\s+(\w+)\(([^)]*)\)\s*(?:->\s*([^\n{]+))?/g;
  let match: RegExpExecArray | null;

  while ((match = cmdRegex.exec(content)) !== null) {
    const [fullMatch, name, paramsStr, returnType] = match;
    const isAsync = fullMatch.includes("async ");

    // Parse parameters
    const params: string[] = [];
    if (paramsStr.trim()) {
      const paramParts = paramsStr.split(",").map((p) => p.trim());
      for (const part of paramParts) {
        if (part) {
          params.push(part);
        }
      }
    }

    commands.push({
      name,
      is_async: isAsync,
      params,
      return_type: returnType ? returnType.trim() : "void",
    });
  }

  return commands;
}

// ─── Code generation ─────────────────────────────────────────────────

/**
 * Generate a Rust emit_all snippet for a given event
 */
function generateRustEmit(eventId: string): string {
  const payloadStruct = toPascalCase(eventId) + "Payload";
  return `// Rust: Emit event to all windows
#[derive(Clone, serde::Serialize)]
struct ${payloadStruct} {
    event_id: String,
    data: serde_json::Value,
    timestamp: String,
}

// Inside a command or setup handler:
app_handle.emit_all("${eventId}", ${payloadStruct} {
    event_id: "${eventId}".to_string(),
    data: serde_json::json!({}),
    timestamp: chrono::Utc::now().to_rfc3339(),
})?;`;
}

/**
 * Generate a React useEffect listener snippet
 */
function generateReactListener(eventId: string): string {
  const interfaceName = toPascalCase(eventId) + "Payload";
  return `// React: Listen for Tauri event
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

interface ${interfaceName} {
  event_id: string;
  data: Record<string, unknown>;
  timestamp: string;
}

function use${toPascalCase(eventId)}Listener() {
  const [payload, setPayload] = useState<${interfaceName} | null>(null);

  useEffect(() => {
    const unlisten = listen<${interfaceName}>("${eventId}", (event) => {
      console.log("Received ${eventId}:", event.payload);
      setPayload(event.payload);
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  return payload;
}`;
}

/**
 * Generate a TypeScript interface for the event payload
 */
function generatePayloadInterface(eventId: string): string {
  const interfaceName = toPascalCase(eventId) + "Payload";
  return `// TypeScript payload interface
export interface ${interfaceName} {
  event_id: string;
  data: Record<string, unknown>;
  timestamp: string;
}

// Type-safe emit helper (for use in Rust-to-React direction)
export type ${toPascalCase(eventId)}Event = {
  event: "${eventId}";
  payload: ${interfaceName};
};`;
}

/**
 * Generate a React-to-Rust invoke snippet
 */
function generateReactInvoke(eventId: string): string {
  const interfaceName = toPascalCase(eventId) + "Args";
  return `// React: Invoke Tauri command
import { invoke } from "@tauri-apps/api/core";

interface ${interfaceName} {
  eventId: string;
  data: Record<string, unknown>;
}

async function invoke${toPascalCase(eventId)}(args: ${interfaceName}): Promise<string> {
  return await invoke<string>("handle_${eventId}", args);
}`;
}

/**
 * Generate a Rust command handler snippet for React-to-Rust
 */
function generateRustHandler(eventId: string): string {
  return `// Rust: Command handler for React invocation
#[tauri::command]
async fn handle_${eventId}(event_id: String, data: serde_json::Value) -> Result<String, String> {
    println!("Handling ${eventId}: {} with data: {:?}", event_id, data);
    // TODO: Implement business logic
    Ok(format!("Processed ${eventId}: {}", event_id))
}

// Don't forget to register in invoke_handler:
// .invoke_handler(tauri::generate_handler![..., handle_${eventId}])`;
}

// ─── Helpers ─────────────────────────────────────────────────────────

function toPascalCase(str: string): string {
  return str
    .split(/[-_]/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join("");
}

// ─── Tool handler ────────────────────────────────────────────────────

export async function handleSyncTauriEvents(
  params: {
    event_id: string;
    direction: "rust-to-react" | "react-to-rust" | "bidirectional";
  },
  pathRegistry: PathMaskingRegistry
): Promise<TauriSyncResult> {
  const mainRsPath = pathRegistry.getTauriMainPath();

  let content: string;
  try {
    content = await readFile(mainRsPath, "utf-8");
  } catch (err) {
    throw new Error(
      `Cannot read Tauri main.rs: ${(err as Error).message}`
    );
  }

  const existingCommands = parseTauriCommands(content);
  const snippets: GeneratedSnippet[] = [];
  const { event_id, direction } = params;

  // Always generate the TypeScript interface
  snippets.push({
    language: "typescript",
    label: "Payload Interface",
    code: generatePayloadInterface(event_id),
  });

  if (direction === "rust-to-react" || direction === "bidirectional") {
    snippets.push({
      language: "rust",
      label: "Rust emit_all",
      code: generateRustEmit(event_id),
    });
    snippets.push({
      language: "tsx",
      label: "React useEffect listener",
      code: generateReactListener(event_id),
    });
  }

  if (direction === "react-to-rust" || direction === "bidirectional") {
    snippets.push({
      language: "tsx",
      label: "React invoke",
      code: generateReactInvoke(event_id),
    });
    snippets.push({
      language: "rust",
      label: "Rust command handler",
      code: generateRustHandler(event_id),
    });
  }

  const virtualId = pathRegistry.getVirtualId(
    mainRsPath.replace("/src/main.rs", "")
  ) || "tauri-src";

  return {
    event_id,
    direction,
    existing_commands: existingCommands,
    generated_snippets: snippets,
    source_ref: virtualId,
  };
}
