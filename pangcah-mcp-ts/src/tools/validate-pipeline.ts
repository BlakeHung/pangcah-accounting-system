/**
 * validate_pipeline_data tool
 *
 * Validates expense data before it enters the Django pipeline.
 * Includes HITL triggers for cultural events and high-value transactions.
 * Supports ElderSimplifiedMode for relaxed validation.
 */

import { shouldTriggerHITL } from "../hitl/triggers.js";

// ─── Types ──────────────────────────────────────────────────────────

export interface SplitInput {
  participant_id: string;
  split_type: "AVERAGE" | "RATIO" | "FIXED" | "SELECTIVE";
  split_value: number;
}

export interface PipelinePayload {
  amount: number;
  type: "EXPENSE" | "INCOME";
  description: string;
  event_type?: string;
  splits?: SplitInput[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  hitl_required: boolean;
  hitl_reason?: string;
  hitl_severity?: string;
}

// ─── Constants ───────────────────────────────────────────────────────

/** Tolerance for floating-point comparison (matches Django views.py) */
const SPLIT_TOLERANCE = 0.01;

// ─── Validation logic ────────────────────────────────────────────────

/**
 * Validate a pipeline payload for the Pangcah accounting system
 */
export function validatePipelineData(
  payload: PipelinePayload,
  elderMode: boolean = false
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // ── Amount validation ──
  if (payload.amount <= 0) {
    errors.push("Amount must be greater than 0");
  }

  if (payload.amount > 999999999.99) {
    errors.push("Amount exceeds maximum allowed value (999,999,999.99)");
  }

  // Check for too many decimal places
  const amountStr = payload.amount.toString();
  const decimalPart = amountStr.split(".")[1];
  if (decimalPart && decimalPart.length > 2) {
    warnings.push(
      `Amount has ${decimalPart.length} decimal places; will be rounded to 2`
    );
  }

  // ── Description validation ──
  if (!elderMode) {
    if (!payload.description || payload.description.trim().length === 0) {
      errors.push("Description is required");
    } else if (payload.description.trim().length < 2) {
      warnings.push("Description is very short; consider adding more detail");
    }
  } else {
    // Elder mode: description is optional
    if (!payload.description || payload.description.trim().length === 0) {
      warnings.push(
        "Elder mode: description is empty but allowed. Consider adding a brief note for records."
      );
    }
  }

  // ── Type validation ──
  if (payload.type !== "EXPENSE" && payload.type !== "INCOME") {
    errors.push(`Invalid type "${payload.type}": must be EXPENSE or INCOME`);
  }

  // ── Split validation ──
  if (payload.splits && payload.splits.length > 0) {
    if (elderMode) {
      // Elder simplified mode: just warn, don't error
      warnings.push(
        "Elder mode: split validation is relaxed. Splits will be auto-calculated if needed."
      );
    } else {
      validateSplits(payload.amount, payload.splits, errors, warnings);
    }
  }

  // ── HITL check ──
  const hitlDecision = shouldTriggerHITL({
    event_type: payload.event_type,
    amount: payload.amount,
  });

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    hitl_required: hitlDecision.required,
    hitl_reason: hitlDecision.reason,
    hitl_severity: hitlDecision.severity,
  };
}

/**
 * Validate that splits are consistent with the total amount
 */
function validateSplits(
  totalAmount: number,
  splits: SplitInput[],
  errors: string[],
  warnings: string[]
): void {
  // Check for duplicate participants
  const participantIds = splits.map((s) => s.participant_id);
  const uniqueIds = new Set(participantIds);
  if (uniqueIds.size !== participantIds.length) {
    errors.push("Duplicate participant IDs found in splits");
  }

  // Check split_value validity
  for (const split of splits) {
    if (split.split_value < 0) {
      errors.push(
        `Split value for participant ${split.participant_id} cannot be negative`
      );
    }
  }

  // Validate based on split type (use the first split's type as reference)
  const splitTypes = new Set(splits.map((s) => s.split_type));

  if (splitTypes.has("FIXED")) {
    // For FIXED splits, split_value is the actual amount each person pays
    const fixedSplits = splits.filter((s) => s.split_type === "FIXED");
    const totalFixed = fixedSplits.reduce((sum, s) => sum + s.split_value, 0);
    const diff = Math.abs(totalFixed - totalAmount);
    if (diff > SPLIT_TOLERANCE) {
      errors.push(
        `Fixed split total (${totalFixed.toFixed(2)}) does not match amount (${totalAmount.toFixed(2)}). Difference: ${diff.toFixed(2)}`
      );
    }
  }

  if (splitTypes.has("RATIO")) {
    // For RATIO splits, split_values should sum to a meaningful total
    const ratioSplits = splits.filter((s) => s.split_type === "RATIO");
    const totalRatio = ratioSplits.reduce((sum, s) => sum + s.split_value, 0);
    if (totalRatio <= 0) {
      errors.push("Ratio split values must sum to a positive number");
    }
    // Verify each ratio participant would receive a non-zero amount
    for (const split of ratioSplits) {
      const share = (split.split_value / totalRatio) * totalAmount;
      if (share < 0.01) {
        warnings.push(
          `Participant ${split.participant_id} ratio results in less than NT$0.01`
        );
      }
    }
  }

  if (splitTypes.has("AVERAGE")) {
    // For AVERAGE, the split_value is typically 1 for each participant
    const avgSplits = splits.filter((s) => s.split_type === "AVERAGE");
    const perPerson = totalAmount / avgSplits.length;
    const roundedTotal = Math.round(perPerson * 100) / 100 * avgSplits.length;
    const diff = Math.abs(roundedTotal - totalAmount);
    if (diff > SPLIT_TOLERANCE) {
      warnings.push(
        `Average split may have rounding discrepancy of NT$${diff.toFixed(2)}`
      );
    }
  }

  // Mixed split types warning
  if (splitTypes.size > 1) {
    warnings.push(
      `Mixed split types detected: ${[...splitTypes].join(", ")}. Ensure this is intentional.`
    );
  }
}

// ─── Tool handler ────────────────────────────────────────────────────

export async function handleValidatePipeline(params: {
  payload: PipelinePayload;
  elder_mode?: boolean;
}): Promise<ValidationResult> {
  return validatePipelineData(params.payload, params.elder_mode ?? false);
}
