/**
 * audit_accounting_logic tool
 *
 * Verifies accounting split math and checks business rules
 * per audit type. Read-only: can only flag issues, never modify data.
 */

// ─── Types ──────────────────────────────────────────────────────────

export interface AuditSplit {
  participant_id: string;
  calculated_amount: number;
  split_type: string;
}

export type AuditType =
  | "TribalReserveFund"
  | "CeremonyCost"
  | "MutualAidBalance"
  | "FamilyEventSplit";

export interface AuditResult {
  passed: boolean;
  discrepancies: string[];
  recommendations: string[];
  audit_type: AuditType;
  total_amount: number;
  split_total: number;
}

// ─── Constants ───────────────────────────────────────────────────────

/** Tolerance for split math comparison (matches Django views.py) */
const TOLERANCE = 0.01;

/** Tribal reserve fund percentage */
const RESERVE_FUND_RATE = 0.1; // 10%

// ─── Audit logic ─────────────────────────────────────────────────────

/**
 * Main audit function: verify splits and apply business rules
 */
export function auditAccountingLogic(
  expenseId: string,
  splits: AuditSplit[],
  totalAmount: number,
  auditType: AuditType
): AuditResult {
  const discrepancies: string[] = [];
  const recommendations: string[] = [];

  // ── Step 1: Basic math verification ──
  const splitTotal = splits.reduce((sum, s) => sum + s.calculated_amount, 0);
  const mathDiff = Math.abs(splitTotal - totalAmount);

  if (mathDiff > TOLERANCE) {
    discrepancies.push(
      `Split total (${splitTotal.toFixed(2)}) does not match expense total (${totalAmount.toFixed(2)}). Difference: NT$${mathDiff.toFixed(2)}`
    );
  }

  // Check for negative amounts
  for (const split of splits) {
    if (split.calculated_amount < 0) {
      discrepancies.push(
        `Participant ${split.participant_id} has negative amount: NT$${split.calculated_amount.toFixed(2)}`
      );
    }
  }

  // Check for zero amounts
  const zeroSplits = splits.filter((s) => s.calculated_amount === 0);
  if (zeroSplits.length > 0) {
    recommendations.push(
      `${zeroSplits.length} participant(s) have NT$0 split amount. Verify this is intentional.`
    );
  }

  // ── Step 2: Business rules per audit type ──
  switch (auditType) {
    case "TribalReserveFund":
      auditTribalReserveFund(
        splits,
        totalAmount,
        discrepancies,
        recommendations
      );
      break;
    case "CeremonyCost":
      auditCeremonyCost(splits, totalAmount, discrepancies, recommendations);
      break;
    case "MutualAidBalance":
      auditMutualAidBalance(splits, discrepancies, recommendations);
      break;
    case "FamilyEventSplit":
      auditFamilyEventSplit(
        splits,
        totalAmount,
        discrepancies,
        recommendations
      );
      break;
  }

  return {
    passed: discrepancies.length === 0,
    discrepancies,
    recommendations,
    audit_type: auditType,
    total_amount: totalAmount,
    split_total: parseFloat(splitTotal.toFixed(2)),
  };
}

// ─── Audit type implementations ──────────────────────────────────────

/**
 * TribalReserveFund: Verify 10% is reserved for tribal fund
 *
 * In Amis community accounting, a portion of group funds is typically
 * reserved for the tribe. This checks that the reserve is properly allocated.
 */
function auditTribalReserveFund(
  splits: AuditSplit[],
  totalAmount: number,
  discrepancies: string[],
  recommendations: string[]
): void {
  const expectedReserve = totalAmount * RESERVE_FUND_RATE;
  const distributedTotal = splits.reduce(
    (sum, s) => sum + s.calculated_amount,
    0
  );
  const impliedReserve = totalAmount - distributedTotal;

  if (impliedReserve < 0) {
    discrepancies.push(
      `Distributed total (${distributedTotal.toFixed(2)}) exceeds expense total (${totalAmount.toFixed(2)}). No reserve fund allocated.`
    );
  } else if (Math.abs(impliedReserve - expectedReserve) > TOLERANCE) {
    // Reserve exists but doesn't match 10%
    if (impliedReserve < expectedReserve) {
      discrepancies.push(
        `Tribal reserve fund is NT$${impliedReserve.toFixed(2)}, less than required 10% (NT$${expectedReserve.toFixed(2)})`
      );
    } else {
      recommendations.push(
        `Tribal reserve fund is NT$${impliedReserve.toFixed(2)}, which exceeds the standard 10% (NT$${expectedReserve.toFixed(2)}). This may be intentional.`
      );
    }
  }

  recommendations.push(
    `Standard tribal reserve: 10% of NT$${totalAmount.toFixed(2)} = NT$${expectedReserve.toFixed(2)}`
  );
}

/**
 * CeremonyCost: Verify equal split among all participants
 *
 * Ceremony costs (ilisin, funerals, etc.) are traditionally shared equally
 * among all participating families.
 */
function auditCeremonyCost(
  splits: AuditSplit[],
  totalAmount: number,
  discrepancies: string[],
  recommendations: string[]
): void {
  if (splits.length === 0) {
    discrepancies.push("No participants found for ceremony cost split");
    return;
  }

  const expectedPerPerson = totalAmount / splits.length;
  let hasUnequalSplit = false;

  for (const split of splits) {
    const diff = Math.abs(split.calculated_amount - expectedPerPerson);
    if (diff > TOLERANCE) {
      hasUnequalSplit = true;
      discrepancies.push(
        `Participant ${split.participant_id} pays NT$${split.calculated_amount.toFixed(2)} but equal share would be NT$${expectedPerPerson.toFixed(2)} (difference: NT$${diff.toFixed(2)})`
      );
    }
  }

  if (!hasUnequalSplit) {
    recommendations.push(
      `Ceremony cost is equally split: NT$${expectedPerPerson.toFixed(2)} per person among ${splits.length} participants`
    );
  } else {
    recommendations.push(
      "Ceremony costs are traditionally split equally. If unequal splits are intentional, document the reason."
    );
  }
}

/**
 * MutualAidBalance: Check reciprocal tracking for malapaliw
 *
 * In the malapaliw (換工) tradition, labor exchange should balance out
 * over time. This audit checks for large imbalances.
 */
function auditMutualAidBalance(
  splits: AuditSplit[],
  discrepancies: string[],
  recommendations: string[]
): void {
  if (splits.length < 2) {
    discrepancies.push(
      "Mutual aid requires at least 2 participants for reciprocal tracking"
    );
    return;
  }

  // Check if any single participant bears a disproportionate share
  const amounts = splits.map((s) => s.calculated_amount);
  const avgAmount =
    amounts.reduce((a, b) => a + b, 0) / amounts.length;
  const maxAmount = Math.max(...amounts);
  const minAmount = Math.min(...amounts);

  // If the max is more than 3x the min, flag it
  if (minAmount > 0 && maxAmount / minAmount > 3) {
    discrepancies.push(
      `Large imbalance detected: highest share (NT$${maxAmount.toFixed(2)}) is ${(maxAmount / minAmount).toFixed(1)}x the lowest (NT$${minAmount.toFixed(2)})`
    );
  }

  // Find participants far from the average
  for (const split of splits) {
    const deviation = Math.abs(split.calculated_amount - avgAmount);
    if (deviation > avgAmount * 0.5 && avgAmount > 0) {
      recommendations.push(
        `Participant ${split.participant_id} deviates significantly from average (NT$${split.calculated_amount.toFixed(2)} vs avg NT$${avgAmount.toFixed(2)}). Track for future reciprocation.`
      );
    }
  }

  recommendations.push(
    "Mutual aid (malapaliw) balances should be tracked across multiple events for fairness."
  );
}

/**
 * FamilyEventSplit: Verify family-based proportional splitting
 *
 * In Amis family events, costs are often split proportionally
 * based on family size or relationship closeness.
 */
function auditFamilyEventSplit(
  splits: AuditSplit[],
  totalAmount: number,
  discrepancies: string[],
  recommendations: string[]
): void {
  if (splits.length === 0) {
    discrepancies.push("No participants found for family event split");
    return;
  }

  // Verify the splits actually sum correctly
  const splitTotal = splits.reduce((sum, s) => sum + s.calculated_amount, 0);
  const diff = Math.abs(splitTotal - totalAmount);

  if (diff > TOLERANCE) {
    discrepancies.push(
      `Family event split total (${splitTotal.toFixed(2)}) differs from expense total (${totalAmount.toFixed(2)}) by NT$${diff.toFixed(2)}`
    );
  }

  // Check for reasonable proportions
  const proportions = splits.map((s) => ({
    id: s.participant_id,
    proportion: totalAmount > 0 ? s.calculated_amount / totalAmount : 0,
  }));

  // Flag anyone bearing more than 50% of a family event cost
  for (const p of proportions) {
    if (p.proportion > 0.5 && splits.length > 2) {
      recommendations.push(
        `Participant ${p.id} bears ${(p.proportion * 100).toFixed(1)}% of the total cost. In family events, consider more balanced distribution.`
      );
    }
  }

  // Check split types are consistent
  const splitTypes = new Set(splits.map((s) => s.split_type));
  if (splitTypes.size > 1) {
    recommendations.push(
      `Mixed split types in family event: ${[...splitTypes].join(", ")}. Family events typically use a consistent split method.`
    );
  }
}

// ─── Tool handler ────────────────────────────────────────────────────

export async function handleAuditAccounting(params: {
  expense_id: string;
  splits: AuditSplit[];
  total_amount: number;
  audit_type: AuditType;
}): Promise<AuditResult> {
  return auditAccountingLogic(
    params.expense_id,
    params.splits,
    params.total_amount,
    params.audit_type
  );
}
