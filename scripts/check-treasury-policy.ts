import assert from "node:assert/strict";
import {
  DEMO_POLICY,
  evaluatePolicy,
  parseStrkAmount,
} from "../src/features/treasury/policy.ts";

const recipient = "0x1234";
const base = {
  recipient,
  purpose: "September contributor grant",
  alreadyCommitted: 0n,
};

assert.equal(parseStrkAmount("1.5"), 1_500_000_000_000_000_000n);
assert.equal(evaluatePolicy({ ...base, amount: "10" }).allowed, true);
assert.equal(evaluatePolicy({ ...base, amount: "10.000000000000000001" }).allowed, false);
assert.equal(evaluatePolicy({ ...base, amount: "0" }).allowed, false);
assert.equal(evaluatePolicy({ ...base, recipient: "not-an-address", amount: "1" }).allowed, false);
assert.equal(
  evaluatePolicy({
    ...base,
    amount: "2.000000000000000001",
    alreadyCommitted: DEMO_POLICY.periodCap - 2n * 10n ** 18n,
  }).allowed,
  false,
);

console.log("Treasury policy checks passed.");
