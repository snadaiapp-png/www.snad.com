import test from "node:test";
import assert from "node:assert/strict";

import {
  extractProvider,
  readSchemaProvider
} from "../../scripts/governance/schema-provider.mjs";

import {
  loadPolicy,
  evaluateTransition
} from "../../scripts/governance/provider-policy.mjs";

const policy = loadPolicy(
  new URL("../../.github/policies/provider-policy.json", import.meta.url)
);

const sqlite = 'datasource db { provider = "sqlite" }';
const postgres = 'datasource db { provider = "postgresql" }';

test("Extract SQLite provider", () => {
  assert.equal(extractProvider(sqlite), "sqlite");
});

test("Extract PostgreSQL provider", () => {
  assert.equal(extractProvider(postgres), "postgresql");
});

test("Ignore line comments", () => {
  assert.equal(
    extractProvider('// datasource db { provider = "mysql" }\n' + sqlite),
    "sqlite"
  );
});

test("Ignore block comments", () => {
  assert.equal(
    extractProvider('/* provider = "mysql" */\n' + postgres),
    "postgresql"
  );
});

test("Ignore datasource text inside strings", () => {
  const schema = 'generator client { output = "datasource db" }\n' + sqlite;
  assert.equal(extractProvider(schema), "sqlite");
});

test("Handle multiline datasource", () => {
  assert.equal(
    extractProvider(
      'datasource db {\n provider = "postgresql"\n url = env("DATABASE_URL")\n}'
    ),
    "postgresql"
  );
});

const rejected = [
  ["Empty schema", ""],
  ["Missing datasource", "model Example {}"],
  ["Missing provider", 'datasource db { url = env("DATABASE_URL") }'],
  ["Unsupported provider", 'datasource db { provider = "mysql" }'],
  ["Duplicate provider", 'datasource db { provider = "sqlite" provider = "postgresql" }'],
  ["Duplicate datasource", sqlite + "\n" + postgres],
  ["Unexpected datasource name", 'datasource other { provider = "sqlite" }'],
  ["Dynamic provider", 'datasource db { provider = env("PROVIDER") }'],
  ["Unterminated string", 'datasource db { provider = "sqlite }'],
  ["Unterminated comment", sqlite + " /*"],
  ["Unclosed datasource", 'datasource db { provider = "sqlite"'],
  ["Unexpected closing brace", sqlite + "}"],
  ["Nested datasource block", 'datasource db { { provider = "sqlite" } }']
];

for (const [name, schema] of rejected) {
  test(`Reject: ${name}`, () => {
    assert.throws(() => extractProvider(schema));
  });
}

test("Reject missing schema file", () => {
  assert.throws(() =>
    readSchemaProvider(
      new URL("./nonexistent-schema.prisma", import.meta.url)
    )
  );
});

test("Allow SQLite to PostgreSQL transition", () => {
  assert.equal(
    evaluateTransition(
      extractProvider(sqlite),
      extractProvider(postgres),
      policy
    ),
    true
  );
});

test("Deny PostgreSQL to SQLite transition", () => {
  assert.equal(
    evaluateTransition(
      extractProvider(postgres),
      extractProvider(sqlite),
      policy
    ),
    false
  );
});
