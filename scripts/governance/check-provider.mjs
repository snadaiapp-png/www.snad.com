import {
  loadPolicy,
  evaluateTransition
} from "./provider-policy.mjs";

import {
  readSchemaProvider
} from "./schema-provider.mjs";

try {
  const args = process.argv.slice(2);

  if (args.length !== 2) {
    throw new Error(
      "Expected base schema and candidate schema paths"
    );
  }

  const policy = loadPolicy(
    new URL(
      "../../.github/policies/provider-policy.json",
      import.meta.url
    )
  );

  const previous = readSchemaProvider(args[0]);
  const current = readSchemaProvider(args[1]);

  if (!evaluateTransition(previous, current, policy)) {
    throw new Error(
      `Provider transition denied: ${previous} -> ${current}`
    );
  }

  console.log(`BASE_PROVIDER=${previous}`);
  console.log(`CANDIDATE_PROVIDER=${current}`);
  console.log("PROVIDER_TRANSITION=ALLOW");
} catch (error) {
  console.error(`PROVIDER_POLICY_DENIED: ${error.message}`);
  process.exitCode = 1;
}
