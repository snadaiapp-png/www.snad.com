import test from "node:test";
import assert from "node:assert/strict";

import {
  mkdtempSync,
  writeFileSync,
  rmSync
} from "node:fs";

import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const cli = fileURLToPath(
  new URL(
    "../../scripts/governance/check-provider.mjs",
    import.meta.url
  )
);

const sqlite = 'datasource db { provider = "sqlite" }';
const postgres = 'datasource db { provider = "postgresql" }';

function runCli(args) {
  const result = spawnSync(
    process.execPath,
    [cli, ...args],
    {
      encoding: "utf8",
      timeout: 10000
    }
  );

  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);

  return result;
}

function withSchemas(previous, current, callback) {
  const dir = mkdtempSync(
    join(tmpdir(), "sanad-governance-")
  );

  try {
    const base = join(dir, "base.prisma");
    const candidate = join(dir, "candidate.prisma");

    if (previous !== null) {
      writeFileSync(base, previous, "utf8");
    }

    if (current !== null) {
      writeFileSync(candidate, current, "utf8");
    }

    callback(base, candidate);
  } finally {
    rmSync(dir, {
      recursive: true,
      force: true
    });
  }
}

function expectAllow(previous, current) {
  withSchemas(previous, current, (base, candidate) => {
    const result = runCli([base, candidate]);

    assert.equal(result.status, 0);
    assert.match(
      result.stdout,
      /PROVIDER_TRANSITION=ALLOW/
    );
  });
}

function expectDeny(previous, current) {
  withSchemas(previous, current, (base, candidate) => {
    const result = runCli([base, candidate]);

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /PROVIDER_POLICY_DENIED/
    );
    assert.doesNotMatch(
      result.stdout,
      /PROVIDER_TRANSITION=ALLOW/
    );
  });
}

test("CLI allows SQLite to SQLite", () => {
  expectAllow(sqlite, sqlite);
});

test("CLI allows SQLite to PostgreSQL", () => {
  expectAllow(sqlite, postgres);
});

test("CLI allows PostgreSQL to PostgreSQL", () => {
  expectAllow(postgres, postgres);
});

test("CLI denies PostgreSQL downgrade", () => {
  expectDeny(postgres, sqlite);
});

test("CLI denies missing base schema", () => {
  expectDeny(null, postgres);
});

test("CLI denies missing candidate schema", () => {
  expectDeny(postgres, null);
});

test("CLI denies empty candidate schema", () => {
  expectDeny(postgres, "");
});

test("CLI denies unsupported provider", () => {
  expectDeny(
    postgres,
    'datasource db { provider = "mysql" }'
  );
});

test("CLI denies missing provider", () => {
  expectDeny(
    postgres,
    'datasource db { url = env("DATABASE_URL") }'
  );
});

test("CLI denies missing arguments", () => {
  const result = runCli([]);

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /PROVIDER_POLICY_DENIED/
  );
});

test("CLI denies excess arguments", () => {
  const result = runCli(["a", "b", "c"]);

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /PROVIDER_POLICY_DENIED/
  );
});
