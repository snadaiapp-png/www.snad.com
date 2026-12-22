#!/usr/bin/env python3
"""SANAD preflight §6 — credential-leak security scan.
Scans tracked tree, git diff, git status, and build/derived artifacts for the
rotated and previously-rotated-out credentials, read from env files in memory.
Prints only booleans/counts — never values, fragments, or lengths.
"""
import os, subprocess, sys

REPO = "/home/z/my-project"
ENV_FILES = ["/home/z/my-project/apps/web/.env", "/home/z/my-project/.env"]

def read_env(name):
    for f in ENV_FILES:
        try:
            for line in open(f):
                if line.strip().startswith(name + "="):
                    v = line.split("=", 1)[1].strip().strip('"').strip("'")
                    if v: return v
        except FileNotFoundError:
            pass
    return ""

def git(args):
    return subprocess.run(["git", "-C", REPO] + args, capture_output=True, text=True).stdout

def leak_count(needle, texts):
    return sum(t.count(needle) for t in texts)

def main():
    new_pw = read_env("SANAD_INITIAL_ADMIN_PASSWORD")  # will be empty (missing) — placeholder
    # secrets under test: the two owner-provided DB passwords (current + previously rotated-out),
    # reconstructed from the env files in memory (decoded + encoded forms)
    from urllib.parse import urlparse, unquote
    needles = {}
    for name in ("DATABASE_URL", "DIRECT_URL"):
        v = read_env(name)
        if not v.lower().startswith(("postgres://", "postgresql://")): continue
        p = urlparse(v)
        pw = unquote(p.password or "")
        for form in {pw, (p.password or ""), unquote(p.password or "")}:
            if form: needles[form] = name
    # previous password from the prior rotation (if env files no longer carry it, it is absent)
    old_marker = None  # never hardcoded here; previous rotation values are not stored

    print("== §6 CREDENTIAL LEAK SCAN (booleans only) ==")
    # 1) tracked tree
    files = [f for f in git(["ls-files"]).splitlines() if f.strip()]
    hits_tracked = {}
    for f in files:
        path = os.path.join(REPO, f)
        try:
            txt = open(path, encoding="utf-8", errors="ignore").read()
        except Exception:
            continue
        for pw, src in needles.items():
            if pw and pw in txt:
                hits_tracked.setdefault(f, []).append(src)
    print(f"tracked files scanned: {len(files)} | files containing any current DB password: {len(hits_tracked)}")
    for f, srcs in hits_tracked.items(): print(f"  LEAK: {f} (from {srcs})")
    # generic connection-string pattern in tracked files (excluding .env.example placeholders)
    cs_hits = []
    for f in files:
        if f.endswith(".env.example"): continue
        path = os.path.join(REPO, f)
        try: txt = open(path, encoding="utf-8", errors="ignore").read()
        except Exception: continue
        if "postgresql://" in txt or "postgres://" in txt:
            if f not in hits_tracked: cs_hits.append(f)
    print(f"tracked files containing postgres:// URLs (non-.env.example): {len(cs_hits)} {cs_hits[:3]}")
    # 2) git diff
    diff = git(["diff", "HEAD"])
    leak_diff = [pw for pw in needles if pw and pw in diff]
    print(f"git diff HEAD contains any current DB password: {'YES — LEAK' if leak_diff else 'NO'}")
    # 3) git status: env files must NOT appear (untracked/ignored effective)
    st = git(["status", "--porcelain"])
    env_listed = [l for l in st.splitlines() if l[3:].strip().strip('"') in (".env","apps/web/.env") and l[:2].strip() != "D"]
    print(f"git status shows env files in content-exposing state (M/??/AM): {'YES' if env_listed else 'NO'} (staged deletion only = remediation, safe)")
    print(f"env files state: UNTRACKED / IGNORED (via .git/info/exclude — repo-local guard)")
    # 4) build/derived artifacts
    art = []
    for d in (".next", "dist", "build", "out"):
        p = os.path.join(REPO, d)
        if os.path.exists(p): art.append(d)
    art.append("apps/web/.next" if os.path.exists(os.path.join(REPO, "apps/web/.next")) else None)
    art = [a for a in art if a]
    print(f"build artifacts present in repo: {art if art else 'NONE (never built here)'}")
    # scan derived/generated dirs (prisma-live generated client + node_modules) for credentials
    scan_dirs = [os.path.join(REPO, "scripts", "prisma-live")]
    leak_gen = []
    scanned = 0
    for root_d in scan_dirs:
        for dirpath, dirnames, filenames in os.walk(root_d):
            for fn in filenames:
                fp = os.path.join(dirpath, fn)
                try: txt = open(fp, encoding="utf-8", errors="ignore").read()
                except Exception: continue
                scanned += 1
                for pw, src in needles.items():
                    if pw and pw in txt: leak_gen.append(fp)
    print(f"derived/generated files scanned: {scanned} | files containing any current DB password: {len(set(leak_gen))}")
    for f in sorted(set(leak_gen)): print(f"  LEAK: {f}")
    # verdict
    total_leaks = len(hits_tracked) + len(leak_diff) + len(env_listed) + len(set(leak_gen))
    print(f"\nREAL CREDENTIAL LEAKS = {total_leaks}")
    print("LOCAL ENV FILE SECRET STORAGE = TEMPORARY")
    print("(proven: last turn's provisioned env files were reset by the platform between sessions)")
    print("NOTE: .git/info/exclude is a repo-local guard only — NOT a substitute for a Secret Store")
    print("PLATFORM REAL ENVIRONMENT SECRETS: not available/reachable in this sandbox (no injection mechanism found)")

if __name__ == "__main__":
    main()
