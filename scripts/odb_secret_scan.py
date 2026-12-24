#!/usr/bin/env python3
"""SANAD V4.1 §2 — pre-bundle secret scan over the ENTIRE git object store.
Scans every blob reachable for the bundle refs (plus the whole ODB for safety).
Reports ONLY pattern names, counts and file paths — never values or fragments.
Exit 0 = safe to bundle, exit 1 = real-secret hits require attention."""
import subprocess, re, sys, collections

REPO = "/home/z/my-project"

# placeholder-looking credential words that are NOT secrets
PLACEHOLDER_WORDS = {
    "password", "pass", "secret", "changeme", "change_me", "example", "placeholder",
    "user", "username", "admin", "postgres", "root", "your-password", "your_password",
    "xxx", "xxxx", "todo", "xxxxx", "test", "dummy", "sample", "faker", "synthetic",
    "local", "localhost", "null", "none", "*****", "$PASSWORD", "${PASSWORD}",
}

PATTERNS = [
    ("PEM_PRIVATE_KEY", re.compile(r"-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY( BLOCK)?-----")),
    ("GITHUB_TOKEN", re.compile(r"\bgh[pos]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b")),
    ("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("SLACK_TOKEN", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("OPENAI_STYLE_KEY", re.compile(r"\bsk-[A-Za-z0-9_-]{30,}\b")),
    ("SUPABASE_SERVICE_ROLE", re.compile(r"service_role")),
    ("JWT_EY_LONG", re.compile(r"\beyJ[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")),
]

def creds_url_pattern():
    # postgres/mysql URL with explicit user:password@
    return re.compile(r"\b(?:postgres(?:ql)?|mysql)://([^:\s\"'`]+):([^@\s\"'`]+)@", re.I)

def blob_map():
    """map sha -> list of file paths (from rev-list --objects --all)"""
    out = subprocess.run(["git", "-C", REPO, "rev-list", "--objects", "--all"],
                         capture_output=True, text=True).stdout
    m = {}
    for line in out.splitlines():
        parts = line.split(" ", 1)
        if len(parts) == 2:
            m.setdefault(parts[0], []).append(parts[1])
    return m

def main():
    paths = blob_map()
    # enumerate every blob in the ODB (superset of bundle content)
    shas = subprocess.run(["git", "-C", REPO, "cat-file", "--batch-all-objects",
                           "--batch-check=%(objecttype) %(objectname)"],
                          capture_output=True, text=True).stdout
    blobs = [l.split()[1] for l in shas.splitlines() if l.startswith("blob ")]
    hits = collections.Counter()
    hit_paths = collections.defaultdict(set)
    cred_url_files = collections.defaultdict(set)
    scanned = 0
    for sha in blobs:
        data = subprocess.run(["git", "-C", REPO, "cat-file", "blob", sha],
                              capture_output=True).stdout
        try:
            txt = data.decode("utf-8", errors="ignore")
        except Exception:
            continue
        scanned += 1
        for name, rx in PATTERNS:
            for m in rx.finditer(txt):
                hits[name] += 1
                for p in paths.get(sha, ["<unreachable>"]):
                    hit_paths[name].add(p)
        for m in creds_url_pattern().finditer(txt):
            user, pw = m.group(1), m.group(2)
            if pw.lower() in PLACEHOLDER_WORDS or user.lower() in PLACEHOLDER_WORDS:
                continue
            for p in paths.get(sha, ["<unreachable>"]):
                cred_url_files[p].add(f"user={user[:2]}**")
    print("== V4.1 ODB SECRET SCAN (counts and paths only) ==")
    print(f"blobs_scanned={scanned}")
    for name, _ in [(n, None) for n, _ in PATTERNS]:
        ps = sorted(hit_paths.get(name, []))
        print(f"{name}: hits={hits.get(name,0)} paths={ps[:6]}{' ...' if len(ps)>6 else ''}")
    print(f"CREDENTIALED_DB_URL (non-placeholder): files={sorted(cred_url_files.keys()) if cred_url_files else 'NONE'}")
    # env files must never be inside the ODB
    env_in_odb = [p for ps in paths.values() for p in ps if p == ".env" or p == "apps/web/.env"]
    print(f"ENV_FILES_IN_ODB: {sorted(set(env_in_odb)) if env_in_odb else 'NONE'}")
    real = sum(v for k, v in hits.items() if k != "SUPABASE_SERVICE_ROLE") + len(cred_url_files) + len(set(env_in_odb))
    print(f"REAL_SECRET_HITS={real}")
    sys.exit(1 if real else 0)

if __name__ == "__main__":
    main()
