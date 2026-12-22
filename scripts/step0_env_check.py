#!/usr/bin/env python3
"""STEP 0 presence check for SANAD_INITIAL_ADMIN_PASSWORD.

Security contract:
- NEVER prints values, lengths, hashes, or fragments of secret values.
- Prints only key names and their status: SET / EMPTY.
- Handles: export prefix, surrounding quotes, CRLF, multiline quoted values.
"""
import os
import sys
import re

REPO = "/home/z/my-project"

CANDIDATE_FILES = [
    ".env",
    ".env.local",
    ".env.development",
    ".env.development.local",
    ".env.production",
    ".env.production.local",
    ".env.test",
    ".env.test.local",
    ".env.admin",
    "apps/web/.env",
    "apps/web/.env.local",
    "apps/web/.env.development",
    "apps/web/.env.production",
]

TARGET_KEYS = {
    "SANAD_INITIAL_ADMIN_PASSWORD",
    "DATABASE_URL",
    "DIRECT_URL",
}

INTERESTING_RE = re.compile(r"ADMIN|PASSWORD|SECRET|TOKEN|DATABASE|DIRECT|SUPABASE|POSTGRES", re.I)


def parse_env_file(path):
    """Parse dotenv-style file. Returns dict key -> bool (True = non-empty value).
    Never retains actual values beyond local scope."""
    status = {}
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            text = fh.read()
    except OSError:
        return status
    # normalize CRLF
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    i = 0
    while i < len(lines):
        raw = lines[i]
        i += 1
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key = line.split("=", 1)[0].strip()
        val = line.split("=", 1)[1]
        # handle multiline quoted value
        stripped = val.strip()
        if stripped[:1] in ('"', "'") and (len(stripped) < 2 or stripped[-1:] != stripped[:1]):
            # value continues on next lines until closing quote
            closed = False
            while i < len(lines) and not closed:
                candidate = lines[i]
                i += 1
                if candidate.strip().endswith(stripped[:1]):
                    closed = True
            status[key] = True  # multiline quoted value counts as set
            continue
        # strip matching surrounding quotes
        if len(stripped) >= 2 and stripped[0] == stripped[-1] and stripped[0] in ('"', "'"):
            stripped = stripped[1:-1]
        status[key] = len(stripped) > 0
    return status


def main():
    findings = {}
    # 1. shell environment (names only)
    shell_env = {}
    for name in sorted(os.environ.keys()):
        shell_env[name] = bool(os.environ[name])
    findings["__shell__"] = shell_env

    # 2. candidate env files
    for rel in CANDIDATE_FILES:
        p = os.path.join(REPO, rel)
        if os.path.isfile(p):
            findings[rel] = parse_env_file(p)

    # --- STEP 0 verdict ---
    verdict = "MISSING"
    where = None
    if shell_env.get("SANAD_INITIAL_ADMIN_PASSWORD", False):
        verdict = "PRESENT"
        where = "shell environment"
    else:
        for rel, kv in findings.items():
            if rel == "__shell__":
                continue
            if kv.get("SANAD_INITIAL_ADMIN_PASSWORD", False):
                verdict = "PRESENT"
                where = rel
                break
    print("STEP0_VERDICT: " + verdict)
    if where:
        print("STEP0_SOURCE: " + where)

    # --- safe detail: key names only, SET/EMPTY ---
    print("--- SHELL ENV interesting keys (names only) ---")
    for name, is_set in sorted(shell_env.items()):
        if INTERESTING_RE.search(name):
            print(f"shell:{name}: " + ("SET" if is_set else "EMPTY"))

    print("--- ENV FILES (key names + status only, no values) ---")
    for rel, kv in findings.items():
        if rel == "__shell__":
            continue
        print(f"[{rel}]")
        for k, is_set in sorted(kv.items()):
            tag = "SET" if is_set else "EMPTY"
            mark = " <== TARGET" if k in TARGET_KEYS else ""
            print(f"  {k}: {tag}{mark}")

    # --- any other env-looking files present on disk (names only) ---
    print("--- OTHER .env* FILES ON DISK (top 3 levels, no node_modules) ---")
    skip_dirs = {"node_modules", ".next", ".git", ".turbo", "dist", "generated"}
    for root, dirs, files in os.walk(REPO):
        dirs[:] = [d for d in dirs if d not in skip_dirs and not d.startswith(".npm")]
        depth = os.path.relpath(root, REPO).count(os.sep)
        if depth > 3:
            dirs[:] = []
            continue
        for fn in files:
            if fn.startswith(".env"):
                rel = os.path.relpath(os.path.join(root, fn), REPO)
                if rel not in CANDIDATE_FILES:
                    print("  unscanned env file: " + rel)


if __name__ == "__main__":
    main()
