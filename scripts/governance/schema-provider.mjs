import { readFileSync } from "node:fs";

const SUPPORTED = new Set(["sqlite", "postgresql"]);

function tokenize(source) {
  if (typeof source !== "string" || !source.trim()) {
    throw new Error("Empty or invalid Prisma schema");
  }

  const tokens = [];
  let i = 0;

  while (i < source.length) {
    const c = source[i];

    if (/\s/.test(c)) {
      i++;
      continue;
    }

    if (source.startsWith("//", i)) {
      while (i < source.length && source[i] !== "\n") {
        i++;
      }
      continue;
    }

    if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);

      if (end < 0) {
        throw new Error("Unterminated comment");
      }

      i = end + 2;
      continue;
    }

    if (c === '"') {
      let value = "";
      let closed = false;

      i++;

      while (i < source.length) {
        const ch = source[i++];

        if (ch === '"') {
          closed = true;
          break;
        }

        if (ch === "\\") {
          if (i >= source.length) {
            throw new Error("Invalid string escape");
          }

          value += ch + source[i++];
        } else {
          value += ch;
        }
      }

      if (!closed) {
        throw new Error("Unterminated string");
      }

      tokens.push({ type: "string", value });
      continue;
    }

    const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(
      source.slice(i)
    );

    if (match) {
      tokens.push({
        type: "identifier",
        value: match[0]
      });

      i += match[0].length;
      continue;
    }

    tokens.push({ type: "symbol", value: c });
    i++;
  }

  return tokens;
}

function isToken(token, type, value) {
  return token?.type === type && token.value === value;
}

export function extractProvider(source) {
  const tokens = tokenize(source);
  const providers = [];

  let depth = 0;
  let datasourceCount = 0;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    if (
      depth === 0 &&
      isToken(token, "identifier", "datasource")
    ) {
      datasourceCount++;

      if (
        !isToken(tokens[i + 1], "identifier", "db") ||
        !isToken(tokens[i + 2], "symbol", "{")
      ) {
        throw new Error("Unexpected datasource declaration");
      }

      i += 3;

      let closed = false;
      let count = 0;

      for (; i < tokens.length; i++) {
        const current = tokens[i];

        if (isToken(current, "symbol", "}")) {
          closed = true;
          break;
        }

        if (isToken(current, "symbol", "{")) {
          throw new Error("Unexpected nested datasource block");
        }

        if (isToken(current, "identifier", "provider")) {
          count++;

          if (
            !isToken(tokens[i + 1], "symbol", "=") ||
            tokens[i + 2]?.type !== "string"
          ) {
            throw new Error("Provider must be a string literal");
          }

          const value = tokens[i + 2].value;

          if (!SUPPORTED.has(value)) {
            throw new Error("Unsupported database provider");
          }

          providers.push(value);
          i += 2;
        }
      }

      if (!closed || count !== 1) {
        throw new Error("Missing or ambiguous provider");
      }

      continue;
    }

    if (isToken(token, "symbol", "{")) {
      depth++;
    }

    if (isToken(token, "symbol", "}")) {
      depth--;

      if (depth < 0) {
        throw new Error("Unexpected closing brace");
      }
    }
  }

  if (
    depth !== 0 ||
    datasourceCount !== 1 ||
    providers.length !== 1
  ) {
    throw new Error("Missing or ambiguous datasource");
  }

  return providers[0];
}

export function readSchemaProvider(path) {
  return extractProvider(readFileSync(path, "utf8"));
}
