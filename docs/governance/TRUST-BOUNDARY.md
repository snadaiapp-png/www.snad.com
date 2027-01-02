# SANAD Governance Trust Boundary

Status: Candidate verification only.

## Verification inputs

The workflow selects the base commit from GitHub event
metadata and verifies the checked-out candidate SHA.

Both Prisma schemas are extracted from Git commit objects.

Missing, malformed or unavailable commit identifiers
must stop verification.

A zero push baseline is rejected.

## Policy trust

The candidate branch contains the policy, parser,
CLI, tests and workflow.

A successful candidate check is not evidence of
independent policy enforcement.

The GitHub event baseline identifies the compared
revision. It does not establish independent policy
provenance or permanent repository-wide policy.

## Required future controls

- Independently trusted policy source.
- Verified enforcement mechanism.
- Required check identity and configuration.
- Owner authorization bound to the exact candidate SHA.
- Separate authorization for repository settings.
- Review of parser compatibility with Prisma validation.

## Acceptance limitations

The provider extractor is not a complete Prisma parser.

The governance workflow does not run Prisma migrations,
seed scripts, application builds or database operations.

The candidate workflow is not a production release gate.

Node.js major version and hosted runner remain mutable.

No new CVE audit is claimed.

## Administrative invariants

Production: NO-GO.
Payments: OFF.
No changes to branch protection or required checks.
No merge without separate authorization.
