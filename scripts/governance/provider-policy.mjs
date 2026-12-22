import { readFileSync } from "node:fs";

const EXPECTED_TRANSITIONS = Object.freeze({
  sqlite: Object.freeze(["sqlite", "postgresql"]),
  postgresql: Object.freeze(["postgresql"])
});

export function validatePolicy(policy) {
  if (!policy || policy.version !== 1) {
    throw new Error("Invalid policy version");
  }

  const providers = policy.supportedProviders;

  if (
    !Array.isArray(providers) ||
    providers.length !== 2 ||
    new Set(providers).size !== 2 ||
    !providers.includes("sqlite") ||
    !providers.includes("postgresql")
  ) {
    throw new Error("Invalid supported providers");
  }

  const transitions = policy.allowedTransitions;

  if (
    !transitions ||
    Object.keys(transitions).length !== 2
  ) {
    throw new Error("Invalid transition policy");
  }

  for (const provider of Object.keys(EXPECTED_TRANSITIONS)) {
    const actual = transitions[provider];
    const expected = EXPECTED_TRANSITIONS[provider];

    if (
      !Array.isArray(actual) ||
      actual.length !== expected.length ||
      new Set(actual).size !== actual.length ||
      !expected.every(value => actual.includes(value))
    ) {
      throw new Error("Unexpected transition policy");
    }
  }

  return true;
}

export function loadPolicy(path) {
  const policy = JSON.parse(readFileSync(path, "utf8"));
  validatePolicy(policy);
  return policy;
}

export function evaluateTransition(previous, current, policy) {
  validatePolicy(policy);

  if (
    typeof previous !== "string" ||
    typeof current !== "string" ||
    !Object.hasOwn(EXPECTED_TRANSITIONS, previous) ||
    !Object.hasOwn(EXPECTED_TRANSITIONS, current)
  ) {
    return false;
  }

  return EXPECTED_TRANSITIONS[previous].includes(current);
}
