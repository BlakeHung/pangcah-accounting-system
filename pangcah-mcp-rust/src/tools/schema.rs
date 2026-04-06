use regex::Regex;
use serde::Serialize;
use serde_json::{json, Value};
use std::fs;

use crate::security::path_masking::PathMaskingRegistry;

/// Base path for the Django backend apps.
const DJANGO_APPS_BASE: &str = "/Users/blakehung/devProjects/pangcah-accounting-workspace/pangcah-accounting-system/backend-django/apps";

/// A single field parsed from a Django model file.
#[derive(Debug, Serialize)]
struct FieldDescriptor {
    name: String,
    field_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    verbose_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    help_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_length: Option<String>,
    required: bool,
}

/// A parsed Django model class.
#[derive(Debug, Serialize)]
struct ModelDescriptor {
    class_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pangcah_label: Option<String>,
    fields: Vec<FieldDescriptor>,
    source: String,
}

/// Pangcah cultural labels for known model names.
fn pangcah_label(class_name: &str) -> Option<&'static str> {
    match class_name {
        "Expense" | "ExpenseSplit" => Some("papotal"),
        "Event" | "EDM" | "ActivityParticipant" | "ActivityLog" => Some("kaemangay"),
        "User" | "UserPreferences" => Some("tamdaw"),
        "Split" => Some("mihecaan"),
        _ => None,
    }
}

/// Parse a Django models.py file and extract model classes + their fields.
fn parse_models(source_content: &str) -> Vec<(String, Vec<FieldDescriptor>)> {
    let mut models: Vec<(String, Vec<FieldDescriptor>)> = Vec::new();

    // Match class declarations that inherit from models.Model (or AbstractUser, etc.)
    let class_re = Regex::new(r"(?m)^class\s+(\w+)\(").unwrap();

    // Field pattern: `name = models.SomeField(`
    let field_re =
        Regex::new(r#"(?m)^\s{4}(\w+)\s*=\s*models\.(\w+)\("#).unwrap();

    // Extract quoted strings for verbose_name / help_text
    let verbose_re = Regex::new(r#"(?m)"([^"]+)"\s*,"#).unwrap();
    let help_text_re = Regex::new(r#"help_text\s*=\s*"([^"]+)""#).unwrap();
    let max_length_re = Regex::new(r"max_length\s*=\s*(\d+)").unwrap();
    let null_re = Regex::new(r"null\s*=\s*True").unwrap();
    let blank_re = Regex::new(r"blank\s*=\s*True").unwrap();

    // Split source into class blocks.
    let class_positions: Vec<(usize, String)> = class_re
        .captures_iter(source_content)
        .map(|cap| (cap.get(0).unwrap().start(), cap[1].to_string()))
        .collect();

    for (idx, (start, class_name)) in class_positions.iter().enumerate() {
        let end = if idx + 1 < class_positions.len() {
            class_positions[idx + 1].0
        } else {
            source_content.len()
        };
        let block = &source_content[*start..end];

        let mut fields = Vec::new();

        for cap in field_re.captures_iter(block) {
            let field_name = cap[1].to_string();
            let field_type = cap[2].to_string();

            // Skip internal Django fields / Meta / methods
            if field_name.starts_with('_') || field_name == "Meta" || field_name == "objects" {
                continue;
            }

            // Find the extent of this field definition (until the next field or
            // closing paren at column 4 level).
            let field_start = cap.get(0).unwrap().start();
            // Grab up to ~600 chars to find the closing paren.
            let field_block_end = (field_start + 600).min(block.len());
            let field_block = &block[field_start..field_block_end];

            let verbose_name = verbose_re
                .captures(field_block)
                .map(|c| c[1].to_string());

            let help_text = help_text_re
                .captures(field_block)
                .map(|c| c[1].to_string());

            let max_length = max_length_re
                .captures(field_block)
                .map(|c| c[1].to_string());

            let has_null = null_re.is_match(field_block);
            let has_blank = blank_re.is_match(field_block);
            let required = !has_null && !has_blank;

            fields.push(FieldDescriptor {
                name: field_name,
                field_type,
                verbose_name,
                help_text,
                max_length,
                required,
            });
        }

        models.push((class_name.clone(), fields));
    }

    models
}

/// Handle the `get_schema_blueprint` tool call.
pub fn handle(args: &Value, path_registry: &mut PathMaskingRegistry) -> Value {
    let module = match args.get("module").and_then(|v| v.as_str()) {
        Some(m) => m,
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: module" }],
                "isError": true
            });
        }
    };

    let include_labels = args
        .get("include_pangcah_labels")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let valid_modules = ["expenses", "events", "users"];
    if !valid_modules.contains(&module) {
        return json!({
            "content": [{ "type": "text", "text": format!("Invalid module '{}'. Must be one of: expenses, events, users", module) }],
            "isError": true
        });
    }

    let file_path = format!("{}/{}/models.py", DJANGO_APPS_BASE, module);

    // Register path in masking registry
    let virtual_id = path_registry.register(&file_path, &format!("{}-models", module));

    let content = match fs::read_to_string(&file_path) {
        Ok(c) => c,
        Err(e) => {
            return json!({
                "content": [{ "type": "text", "text": format!("Failed to read {}: {}", virtual_id, e) }],
                "isError": true
            });
        }
    };

    let parsed = parse_models(&content);

    let descriptors: Vec<ModelDescriptor> = parsed
        .into_iter()
        .map(|(class_name, fields)| {
            let label = if include_labels {
                pangcah_label(&class_name).map(|s| s.to_string())
            } else {
                None
            };
            ModelDescriptor {
                class_name,
                pangcah_label: label,
                fields,
                source: virtual_id.clone(),
            }
        })
        .collect();

    let text = serde_json::to_string_pretty(&descriptors).unwrap_or_default();
    let masked = path_registry.mask_output(&text);

    json!({
        "content": [{
            "type": "text",
            "text": masked
        }]
    })
}
