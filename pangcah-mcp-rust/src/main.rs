mod hitl;
mod protocol;
mod security;
mod tools;

use protocol::jsonrpc::{JsonRpcRequest, JsonRpcResponse};
use security::path_masking::PathMaskingRegistry;
use serde_json::{json, Value};
use std::io::{self, BufRead, Read, Write};
use std::sync::Mutex;

/// Server metadata returned during the `initialize` handshake.
fn server_info() -> Value {
    json!({
        "protocolVersion": "2024-11-05",
        "capabilities": {
            "tools": {}
        },
        "serverInfo": {
            "name": "pangcah-mcp",
            "version": "1.0.0"
        }
    })
}

/// Write a JSON-RPC response to stdout with Content-Length header framing.
fn write_response(resp: &JsonRpcResponse) {
    let body = serde_json::to_string(resp).expect("Failed to serialize response");
    let header = format!("Content-Length: {}\r\n\r\n", body.len());
    let stdout = io::stdout();
    let mut out = stdout.lock();
    let _ = out.write_all(header.as_bytes());
    let _ = out.write_all(body.as_bytes());
    let _ = out.flush();
}

/// Attempt to read one message from stdin.
///
/// Supports two framing modes:
///   1. **Content-Length header framing** (MCP standard):
///      `Content-Length: N\r\n\r\n<N bytes>`
///   2. **Raw JSON line** (simple testing with `echo '...' | cargo run`):
///      A single line that starts with `{`.
///
/// Returns `None` on EOF.
fn read_message(reader: &mut impl BufRead) -> Option<String> {
    let mut header_line = String::new();
    loop {
        header_line.clear();
        let bytes_read = reader.read_line(&mut header_line).ok()?;
        if bytes_read == 0 {
            return None; // EOF
        }

        let trimmed = header_line.trim();

        // Skip empty lines between messages
        if trimmed.is_empty() {
            continue;
        }

        // Mode 2: raw JSON line (starts with '{')
        if trimmed.starts_with('{') {
            return Some(trimmed.to_string());
        }

        // Mode 1: Content-Length header
        if let Some(rest) = trimmed.strip_prefix("Content-Length:") {
            let length: usize = rest.trim().parse().ok()?;

            // Consume the blank line after the header
            let mut blank = String::new();
            reader.read_line(&mut blank).ok()?;

            // Read exactly `length` bytes
            let mut body = vec![0u8; length];
            reader.read_exact(&mut body).ok()?;
            return Some(String::from_utf8_lossy(&body).to_string());
        }

        // Unknown line; skip and keep reading
    }
}

/// Process a single JSON-RPC request and return an optional response.
/// Notifications (id == None) do not produce a response.
fn handle_request(
    req: JsonRpcRequest,
    path_registry: &Mutex<PathMaskingRegistry>,
) -> Option<JsonRpcResponse> {
    let id = match req.id {
        Some(id) => id,
        None => {
            // This is a notification (e.g. "initialized"); no response.
            return None;
        }
    };

    let resp = match req.method.as_str() {
        // ── MCP initialize handshake ──────────────────────────────────
        "initialize" => JsonRpcResponse::success(id, server_info()),

        // ── tools/list ────────────────────────────────────────────────
        "tools/list" => {
            let defs = tools::tool_definitions();
            JsonRpcResponse::success(id, json!({ "tools": defs }))
        }

        // ── tools/call ────────────────────────────────────────────────
        "tools/call" => {
            let params = req.params.unwrap_or(Value::Null);
            let tool_name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let arguments = params.get("arguments").cloned().unwrap_or(json!({}));

            let mut registry = path_registry.lock().unwrap();
            let result = tools::dispatch_tool(tool_name, &arguments, &mut registry);
            JsonRpcResponse::success(id, result)
        }

        // ── Unknown method ────────────────────────────────────────────
        other => JsonRpcResponse::error(id, -32601, format!("Method not found: {}", other)),
    };

    Some(resp)
}

#[tokio::main]
async fn main() {
    // Shared state
    let path_registry = Mutex::new(PathMaskingRegistry::new());

    let stdin = io::stdin();
    let mut reader = stdin.lock();

    // Log to stderr so it doesn't interfere with the JSON-RPC stdout channel.
    eprintln!("[pangcah-mcp] Server started. Listening on stdin...");

    loop {
        let message = match read_message(&mut reader) {
            Some(m) => m,
            None => {
                eprintln!("[pangcah-mcp] EOF on stdin, shutting down.");
                break;
            }
        };

        let req: JsonRpcRequest = match serde_json::from_str(&message) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("[pangcah-mcp] Failed to parse request: {}", e);
                // Send a parse error response with null id
                let resp = JsonRpcResponse::error(Value::Null, -32700, format!("Parse error: {}", e));
                write_response(&resp);
                continue;
            }
        };

        eprintln!("[pangcah-mcp] -> {}", req.method);

        if let Some(resp) = handle_request(req, &path_registry) {
            write_response(&resp);
        }
    }
}
