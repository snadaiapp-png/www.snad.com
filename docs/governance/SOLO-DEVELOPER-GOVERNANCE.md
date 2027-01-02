# SANAD Solo Developer Governance

Status: Candidate implementation.

## Invariants

- Production remains NO-GO.
- Payments remain OFF.
- No direct changes to protected main.
- No merge without separate owner authorization.
- No real database access during governance tests.
- Existing database regression evidence remains preserved.

## Provider policy

Supported providers: sqlite and postgresql.

Allowed transitions:

- sqlite to sqlite
- sqlite to postgresql
- postgresql to postgresql

All other transitions are denied.

Invalid or unavailable policy data must cause verification failure.

## Limitations

The policy module evaluates provider identifiers only.
It does not yet extract providers from Prisma schemas.

The policy and tests are candidate-controlled files.
Their existence does not establish trusted enforcement.

Independent policy provenance and GitHub enforcement
remain unresolved.

Human reviewer independence is unavailable in the
current single-owner governance model.

## Administrative boundary

No changes to branch protection, required checks,
rulesets, repository visibility or approval counts
are authorized by this candidate implementation.

## Rollback

Before integration, discard the candidate changes
through a separately authorized Git operation.

After integration, use a reviewed revert proposal.
Do not weaken branch protection as a rollback mechanism.
