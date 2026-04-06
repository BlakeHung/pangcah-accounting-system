use serde_json::{json, Value};

use crate::hitl::triggers::should_trigger_hitl;

/// Handle the `validate_pipeline_data` tool call.
pub fn handle(args: &Value) -> Value {
    let payload = match args.get("payload") {
        Some(p) => p,
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: payload" }],
                "isError": true
            });
        }
    };

    let amount = payload.get("amount").and_then(|v| v.as_f64());
    let expense_type = payload.get("type").and_then(|v| v.as_str());
    let description = payload.get("description").and_then(|v| v.as_str()).unwrap_or("");
    let event_type = payload.get("event_type").and_then(|v| v.as_str());
    let is_historical_edit = payload
        .get("is_historical_edit")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let elder_mode = payload
        .get("elder_mode")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let splits = payload.get("splits").and_then(|v| v.as_array());

    let mut errors: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    // --- Basic validation (skip some checks in elder mode) ---

    // Amount is required
    let amt = match amount {
        Some(a) => {
            if a <= 0.0 && !elder_mode {
                errors.push("Amount must be positive".into());
            }
            a
        }
        None => {
            errors.push("Missing required field: amount".into());
            0.0
        }
    };

    // Type is required
    match expense_type {
        Some(t) if t == "EXPENSE" || t == "INCOME" => {}
        Some(t) => {
            errors.push(format!("Invalid type '{}'. Must be EXPENSE or INCOME", t));
        }
        None => {
            errors.push("Missing required field: type".into());
        }
    }

    // Description check (relaxed in elder mode)
    if !elder_mode && description.is_empty() {
        warnings.push("Description is empty; consider adding one for record keeping".into());
    }

    // --- Split validation ---
    if let Some(split_arr) = splits {
        if !split_arr.is_empty() {
            let split_sum: f64 = split_arr
                .iter()
                .filter_map(|s| s.get("amount").and_then(|a| a.as_f64()))
                .sum();

            let tolerance = 0.01;
            let diff = (split_sum - amt).abs();
            if diff > tolerance {
                errors.push(format!(
                    "Split amounts sum to {:.2}, but total is {:.2} (difference: {:.2} exceeds tolerance {:.2})",
                    split_sum, amt, diff, tolerance
                ));
            }

            // Check for splits with zero or negative amounts
            for (i, split) in split_arr.iter().enumerate() {
                let split_amt = split.get("amount").and_then(|a| a.as_f64()).unwrap_or(0.0);
                if split_amt <= 0.0 && !elder_mode {
                    warnings.push(format!("Split[{}] has non-positive amount: {:.2}", i, split_amt));
                }
                if split.get("participant").and_then(|p| p.as_str()).is_none() {
                    errors.push(format!("Split[{}] is missing 'participant' field", i));
                }
            }
        }
    }

    // --- HITL evaluation ---
    let hitl = should_trigger_hitl(event_type, Some(amt), is_historical_edit);

    let valid = errors.is_empty();

    let result = json!({
        "valid": valid,
        "errors": errors,
        "warnings": warnings,
        "hitl_required": hitl.required,
        "hitl_reason": hitl.reason,
        "hitl_severity": hitl.severity,
        "elder_mode": elder_mode
    });

    json!({
        "content": [{
            "type": "text",
            "text": serde_json::to_string_pretty(&result).unwrap_or_default()
        }]
    })
}
