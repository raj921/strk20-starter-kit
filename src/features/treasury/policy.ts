import { validateAndParseAddress } from "starknet";

export const STRK_DECIMALS = 18n;
const STRK_UNIT = 10n ** STRK_DECIMALS;

export type TreasuryRequestStatus =
  | "draft"
  | "awaiting_review"
  | "approved"
  | "submitting"
  | "confirmed"
  | "failed";

export interface TreasuryPolicy {
  name: string;
  perRequestCap: bigint;
  periodCap: bigint;
  reviewerName: string;
}

export interface TreasuryRequest {
  id: string;
  recipient: string;
  amount: bigint;
  purpose: string;
  status: TreasuryRequestStatus;
  transactionHash?: string;
}

export interface PolicyVerdict {
  allowed: boolean;
  reasons: string[];
  normalizedRecipient?: string;
  amount?: bigint;
}

export const DEMO_POLICY: TreasuryPolicy = {
  name: "Stewardship policy · August sandbox",
  perRequestCap: 10n * STRK_UNIT,
  periodCap: 25n * STRK_UNIT,
  reviewerName: "Second operator",
};

export function parseStrkAmount(value: string): bigint | undefined {
  const match = value.trim().match(/^(\d+)(?:\.(\d{1,18}))?$/);
  if (!match) return undefined;

  const [, whole, fraction = ""] = match;
  return BigInt(whole) * STRK_UNIT + BigInt(fraction.padEnd(18, "0"));
}

export function formatStrkAmount(value: bigint): string {
  const whole = value / STRK_UNIT;
  const fraction = (value % STRK_UNIT)
    .toString()
    .padStart(18, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function evaluatePolicy({
  recipient,
  amount,
  purpose,
  alreadyCommitted,
  policy = DEMO_POLICY,
}: {
  recipient: string;
  amount: string;
  purpose: string;
  alreadyCommitted: bigint;
  policy?: TreasuryPolicy;
}): PolicyVerdict {
  const reasons: string[] = [];
  let normalizedRecipient: string | undefined;

  try {
    normalizedRecipient = validateAndParseAddress(recipient.trim());
  } catch {
    reasons.push("Enter a valid Starknet recipient address.");
  }

  const parsedAmount = parseStrkAmount(amount);
  if (parsedAmount === undefined || parsedAmount === 0n) {
    reasons.push("Enter a STRK amount greater than zero with up to 18 decimals.");
  } else {
    if (parsedAmount > policy.perRequestCap) {
      reasons.push(
        `This request exceeds the ${formatStrkAmount(policy.perRequestCap)} STRK per-request cap.`,
      );
    }
    if (parsedAmount + alreadyCommitted > policy.periodCap) {
      reasons.push(
        `This request exceeds the ${formatStrkAmount(policy.periodCap)} STRK sandbox budget.`,
      );
    }
  }

  const trimmedPurpose = purpose.trim();
  if (trimmedPurpose.length < 3 || trimmedPurpose.length > 120) {
    reasons.push("Add a purpose between 3 and 120 characters.");
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    normalizedRecipient,
    amount: parsedAmount,
  };
}
