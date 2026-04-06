use serde::Serialize;

/// Severity levels for HITL (Human-In-The-Loop) decisions.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Low,
    Medium,
    High,
    Critical,
}

/// The result of evaluating whether a human review gate should fire.
#[derive(Debug, Clone, Serialize)]
pub struct HITLDecision {
    pub required: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub severity: Severity,
}

/// Cultural ceremony event types that always require elder/human review.
const CULTURAL_EVENTS: &[&str] = &["ilisin", "funeral", "malapaliw"];

/// Amount threshold above which HITL is forced.
const AMOUNT_THRESHOLD: f64 = 10_000.0;

/// Evaluate whether a human-in-the-loop review is required based on the
/// combination of event type, amount, and whether this is a historical edit.
pub fn should_trigger_hitl(
    event_type: Option<&str>,
    amount: Option<f64>,
    is_historical_edit: bool,
) -> HITLDecision {
    // 1. Cultural events -> Critical, always require HITL
    if let Some(et) = event_type {
        let et_lower = et.to_lowercase();
        if CULTURAL_EVENTS.iter().any(|&c| c == et_lower) {
            return HITLDecision {
                required: true,
                reason: Some(format!(
                    "Cultural event '{}' requires elder review before processing",
                    et
                )),
                severity: Severity::Critical,
            };
        }
    }

    // 2. Large amounts -> High severity, force HITL
    if let Some(amt) = amount {
        if amt > AMOUNT_THRESHOLD {
            return HITLDecision {
                required: true,
                reason: Some(format!(
                    "Amount {} exceeds threshold of {}; human approval required",
                    amt, AMOUNT_THRESHOLD
                )),
                severity: Severity::High,
            };
        }
    }

    // 3. Historical record edits -> Medium severity
    if is_historical_edit {
        return HITLDecision {
            required: true,
            reason: Some("Editing a historical record requires review".into()),
            severity: Severity::Medium,
        };
    }

    // No trigger
    HITLDecision {
        required: false,
        reason: None,
        severity: Severity::Low,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cultural_event_triggers() {
        let d = should_trigger_hitl(Some("ilisin"), None, false);
        assert!(d.required);
        assert_eq!(d.severity, Severity::Critical);
    }

    #[test]
    fn large_amount_triggers() {
        let d = should_trigger_hitl(None, Some(50_000.0), false);
        assert!(d.required);
        assert_eq!(d.severity, Severity::High);
    }

    #[test]
    fn historical_edit_triggers() {
        let d = should_trigger_hitl(None, None, true);
        assert!(d.required);
        assert_eq!(d.severity, Severity::Medium);
    }

    #[test]
    fn no_trigger() {
        let d = should_trigger_hitl(None, Some(500.0), false);
        assert!(!d.required);
        assert_eq!(d.severity, Severity::Low);
    }
}
