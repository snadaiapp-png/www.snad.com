import test from "node:test";
import assert from "node:assert/strict";

import {
  loadPolicy,
  validatePolicy,
  evaluateTransition
} from "../../scripts/governance/provider-policy.mjs";

const policy = loadPolicy(
  new URL("../../.github/policies/provider-policy.json", import.meta.url)
);

const cases = [
  ["sqlite", "sqlite", true],
  ["sqlite", "postgresql", true],
  ["postgresql", "postgresql", true],
  ["postgresql", "sqlite", false],
  ["mysql", "postgresql", false],
  ["postgresql", "mysql", false],
  ["", "postgresql", false],
  ["postgresql", "", false],
  [null, "postgresql", false],
  ["postgresql", undefined, false],
  ["PostgreSQL", "sqlite", false],
  ["postgresql", " sqlite", false],
  ["__proto__", "sqlite", false],
  ["constructor", "postgresql", false]
];

for (const [previous, current, expected] of cases) {
  test(
    `${String(previous)} -> ${String(current)} = ${expected}`,
    () => {
      assert.equal(
        evaluateTransition(previous, current, policy),
        expected
      );
    }
  );
}

test("Reject missing policy", () => {
  assert.throws(() => validatePolicy(null));
});

test("Reject unsupported policy version", () => {
  assert.throws(() => validatePolicy({
    ...policy,
    version: 999
  }));
});

test("Reject modified downgrade policy", () => {
  const modified = structuredClone(policy);
  modified.allowedTransitions.postgresql.push("sqlite");

  assert.throws(() =>
    evaluateTransition("postgresql", "sqlite", modified)
  );
});

test("Reject missing transition", () => {
  const modified = structuredClone(policy);
  delete modified.allowedTransitions.postgresql;

  assert.throws(() => validatePolicy(modified));
});

test("Reject duplicate providers", () => {
  const modified = structuredClone(policy);
  modified.supportedProviders = ["sqlite", "sqlite"];

  assert.throws(() => validatePolicy(modified));
});

test("Reject missing policy file", () => {
  assert.throws(() =>
    loadPolicy(new URL("./nonexistent-policy.json", import.meta.url))
  );
});
