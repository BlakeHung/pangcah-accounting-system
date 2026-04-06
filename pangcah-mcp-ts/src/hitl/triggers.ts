/**
 * HITL (Human-In-The-Loop) Decision Logic
 *
 * Determines when human approval is required for operations
 * in the Pangcah accounting system. Cultural events and
 * high-value transactions always require human oversight.
 */

export interface HITLDecision {
  required: boolean;
  reason?: string;
  severity: "low" | "medium" | "high" | "critical";
}

/**
 * Cultural event types that always require HITL approval.
 * These are significant Amis (Pangcah) cultural activities
 * where financial decisions carry community-wide impact.
 */
const CULTURAL_EVENT_TYPES = [
  "ilisin", // 豐年祭 - Harvest Festival, the most important Amis ceremony
  "funeral", // 喪禮 - Funeral ceremonies
  "malapaliw", // 換工 - Mutual labor exchange tradition
] as const;

/** Amount threshold above which HITL is required (in TWD) */
const HIGH_AMOUNT_THRESHOLD = 10000;

/**
 * Evaluate whether a given operation requires human-in-the-loop approval
 */
export function shouldTriggerHITL(data: {
  event_type?: string;
  amount?: number;
  is_historical_edit?: boolean;
}): HITLDecision {
  // Cultural events are critical — always require human oversight
  if (data.event_type) {
    const normalizedType = data.event_type.toLowerCase().trim();
    if (
      CULTURAL_EVENT_TYPES.includes(
        normalizedType as (typeof CULTURAL_EVENT_TYPES)[number]
      )
    ) {
      return {
        required: true,
        reason: `Cultural event type "${data.event_type}" requires elder/community approval before proceeding`,
        severity: "critical",
      };
    }
  }

  // High-value transactions need human review
  if (data.amount !== undefined && data.amount > HIGH_AMOUNT_THRESHOLD) {
    return {
      required: true,
      reason: `Amount NT$${data.amount.toLocaleString()} exceeds threshold of NT$${HIGH_AMOUNT_THRESHOLD.toLocaleString()} — requires approval`,
      severity: "high",
    };
  }

  // Historical record modifications need review
  if (data.is_historical_edit) {
    return {
      required: true,
      reason:
        "Modifying historical records requires approval to maintain audit integrity",
      severity: "medium",
    };
  }

  // No HITL required
  return {
    required: false,
    severity: "low",
  };
}
