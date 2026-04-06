use serde_json::{json, Value};

/// Audit types supported by this tool.
#[derive(Debug, PartialEq)]
enum AuditType {
    TribalReserveFund,
    CeremonyCost,
    MutualAidBalance,
    FamilyEventSplit,
}

impl AuditType {
    fn from_str(s: &str) -> Option<Self> {
        match s {
            "TribalReserveFund" => Some(Self::TribalReserveFund),
            "CeremonyCost" => Some(Self::CeremonyCost),
            "MutualAidBalance" => Some(Self::MutualAidBalance),
            "FamilyEventSplit" => Some(Self::FamilyEventSplit),
            _ => None,
        }
    }
}

/// Handle the `audit_accounting_logic` tool call.
///
/// This is a **read-only** audit: it can flag discrepancies and make
/// recommendations but never modifies data.
pub fn handle(args: &Value) -> Value {
    let expense_id = match args.get("expense_id").and_then(|v| v.as_str()) {
        Some(id) => id.to_string(),
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: expense_id" }],
                "isError": true
            });
        }
    };

    let splits = match args.get("splits").and_then(|v| v.as_array()) {
        Some(s) => s.clone(),
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: splits" }],
                "isError": true
            });
        }
    };

    let total_amount = match args.get("total_amount").and_then(|v| v.as_f64()) {
        Some(a) => a,
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: total_amount" }],
                "isError": true
            });
        }
    };

    let audit_type_str = match args.get("audit_type").and_then(|v| v.as_str()) {
        Some(at) => at,
        None => {
            return json!({
                "content": [{ "type": "text", "text": "Missing required parameter: audit_type" }],
                "isError": true
            });
        }
    };

    let audit_type = match AuditType::from_str(audit_type_str) {
        Some(at) => at,
        None => {
            return json!({
                "content": [{ "type": "text", "text": format!("Invalid audit_type '{}'. Must be one of: TribalReserveFund, CeremonyCost, MutualAidBalance, FamilyEventSplit", audit_type_str) }],
                "isError": true
            });
        }
    };

    let mut discrepancies: Vec<String> = Vec::new();
    let mut recommendations: Vec<String> = Vec::new();

    // Compute split sum
    let split_sum: f64 = splits
        .iter()
        .filter_map(|s| s.get("amount").and_then(|a| a.as_f64()))
        .sum();

    let split_count = splits.len();

    match audit_type {
        AuditType::TribalReserveFund => {
            // 10% of total should be reserved for tribal fund
            let expected_reserve = total_amount * 0.10;
            let reserve_split = splits
                .iter()
                .find(|s| {
                    s.get("participant")
                        .and_then(|p| p.as_str())
                        .map(|p| p.to_lowercase().contains("reserve") || p.to_lowercase().contains("tribal"))
                        .unwrap_or(false)
                });

            match reserve_split {
                Some(rs) => {
                    let reserve_amount = rs.get("amount").and_then(|a| a.as_f64()).unwrap_or(0.0);
                    let tolerance = 0.01;
                    if (reserve_amount - expected_reserve).abs() > tolerance {
                        discrepancies.push(format!(
                            "Tribal reserve fund amount is {:.2}, expected 10% of total = {:.2}",
                            reserve_amount, expected_reserve
                        ));
                    }
                }
                None => {
                    discrepancies.push(format!(
                        "No tribal reserve fund split found. Expected 10% = {:.2} to be allocated",
                        expected_reserve
                    ));
                    recommendations.push(
                        "Add a split entry with participant 'tribal_reserve' for 10% of total"
                            .into(),
                    );
                }
            }
        }

        AuditType::CeremonyCost => {
            // Ceremony costs should be split equally among participants
            if split_count == 0 {
                discrepancies.push("No splits found for ceremony cost audit".into());
            } else {
                let expected_each = total_amount / split_count as f64;
                let tolerance = 0.01;

                for (i, split) in splits.iter().enumerate() {
                    let amt = split.get("amount").and_then(|a| a.as_f64()).unwrap_or(0.0);
                    if (amt - expected_each).abs() > tolerance {
                        let participant = split
                            .get("participant")
                            .and_then(|p| p.as_str())
                            .unwrap_or("unknown");
                        discrepancies.push(format!(
                            "Split[{}] (participant: {}) is {:.2}, expected equal share {:.2}",
                            i, participant, amt, expected_each
                        ));
                    }
                }

                if !discrepancies.is_empty() {
                    recommendations.push(format!(
                        "Ceremony costs should be split equally: {:.2} per participant ({} participants)",
                        expected_each, split_count
                    ));
                }
            }
        }

        AuditType::MutualAidBalance => {
            // Verify that the sum of all splits equals the total amount
            let tolerance = 0.01;
            let diff = (split_sum - total_amount).abs();
            if diff > tolerance {
                discrepancies.push(format!(
                    "Split sum {:.2} does not match total amount {:.2} (difference: {:.2})",
                    split_sum, total_amount, diff
                ));
                recommendations
                    .push("Adjust split amounts so they sum exactly to the total".into());
            }

            // Check for negative balances
            for (i, split) in splits.iter().enumerate() {
                let amt = split.get("amount").and_then(|a| a.as_f64()).unwrap_or(0.0);
                if amt < 0.0 {
                    let participant = split
                        .get("participant")
                        .and_then(|p| p.as_str())
                        .unwrap_or("unknown");
                    discrepancies.push(format!(
                        "Split[{}] (participant: {}) has negative amount {:.2}",
                        i, participant, amt
                    ));
                    recommendations.push(format!(
                        "Participant '{}' has a negative balance; verify mutual aid accounting",
                        participant
                    ));
                }
            }
        }

        AuditType::FamilyEventSplit => {
            // Family events: verify all splits are accounted for and sum matches
            let tolerance = 0.01;
            let diff = (split_sum - total_amount).abs();
            if diff > tolerance {
                discrepancies.push(format!(
                    "Family event split sum {:.2} != total {:.2} (diff: {:.2})",
                    split_sum, total_amount, diff
                ));
            }

            // Check for duplicate participants
            let mut seen_participants = std::collections::HashSet::new();
            for (i, split) in splits.iter().enumerate() {
                if let Some(participant) = split.get("participant").and_then(|p| p.as_str()) {
                    if !seen_participants.insert(participant.to_string()) {
                        discrepancies.push(format!(
                            "Split[{}]: duplicate participant '{}'",
                            i, participant
                        ));
                    }
                }
            }

            if split_count < 2 {
                recommendations
                    .push("Family event splits typically involve 2+ family units".into());
            }
        }
    }

    let passed = discrepancies.is_empty();

    let result = json!({
        "expense_id": expense_id,
        "audit_type": audit_type_str,
        "passed": passed,
        "discrepancies": discrepancies,
        "recommendations": recommendations,
        "split_count": split_count,
        "split_sum": split_sum,
        "total_amount": total_amount,
        "note": "Read-only audit: no data was modified"
    });

    json!({
        "content": [{
            "type": "text",
            "text": serde_json::to_string_pretty(&result).unwrap_or_default()
        }]
    })
}
