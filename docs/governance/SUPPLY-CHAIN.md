# SANAD Governance Supply Chain

## Dependency provenance

The governance candidate workflow reuses the action
commit pins from previously tested SANAD CI:

Source commit:
49d9762b1ae9116c024c17f91723e89c0a8a79d4

- actions/checkout v7.0.1
  3d3c42e5aac5ba805825da76410c181273ba90b1

- actions/setup-node v7.1.0
  949feb2413d6458794dcd2491c4babbbce0c15c1

No npm packages or database service containers are
required for these governance tests.

## Permissions

- Repository contents: read.
- Checkout credentials are not persisted.
- No deployment environment is selected.
- No application or database secrets are referenced.
- No privileged pull_request_target execution.

## Residual risks

The runner label and Node.js major version are mutable.

Action commit pinning does not establish that all
transitive runtime dependencies are vulnerability-free.

The workflow and its tests are candidate-controlled.

This workflow is not an independently trusted
provider-policy enforcement mechanism.

Repository-wide SHA pinning and action restrictions
require separate administrative authorization.

No new vulnerability audit is claimed by this change.

## Administrative boundary

Production remains NO-GO.
Payments remain OFF.
Branch protection and required checks remain unchanged.
