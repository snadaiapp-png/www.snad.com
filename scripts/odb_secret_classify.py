#!/usr/bin/env python3
"""V4.1 §2 — classify the 3 flagged ODB items using BOOLEANS ONLY.
Never prints values, fragments, or lengths of any credential-like string."""
import subprocess, re, sys, collections

REPO = "/home/z/my-project"

def blob_map():
    out = subprocess.run(["git", "-C", REPO, "rev-list", "--objects", "--all"],
                         capture_output=True, text=True).stdout
    m = {}
    for line in out.splitlines():
        p = line.split(" ", 1)
        if len(p) == 2: m.setdefault(p[0], []).append(p[1])
    return m

def get_blob(sha): return subprocess.run(["git", "-C", REPO, "cat-file", "blob", sha],
                                          capture_output=True).stdout.decode("utf-8", errors="ignore")

def high_entropy_bool(s):
    classes = sum([any(c.isdigit() for c in s), any(c.isalpha() for c in s),
                   any(not c.isalnum() for c in s)])
    return classes >= 3 and len(s) >= 16

def main():
    paths = blob_map()
    print("== ITEM 1: env blobs in history (booleans) ==")
    env_shas = [sha for sha, ps in paths.items() if ".env" in ps or "apps/web/.env" in ps]
    for sha in sorted(set(env_shas)):
        txt = get_blob(sha)
        cred_url = bool(re.search(r"\bpostgres(?:ql)?://[^:\s\"']+:[^@\s\"']+@", txt, re.I))
        assigned = bool(re.search(r"(?im)^\s*[A-Z_]*(PASSWORD|SECRET|TOKEN|API_?KEY|KEY)\w*\s*=\s*\S+$", txt))
        sqlite_url = bool(re.search(r"file:\./", txt))
        begins_key = bool(re.search(r"BEGIN [A-Z ]*PRIVATE KEY", txt))
        supa = "supabase" in txt.lower()
        he = high_entropy_bool(re.sub(r"\s", "", txt))
        files = sorted(set(paths[sha]))
        print(f"blob {sha[:10]} paths={files} credentialed_pg_url={cred_url} assigned_secret_vars={assigned} sqlite_file_url={sqlite_url} private_key_block={begins_key} mentions_supabase={supa} overall_high_entropy={he}")
    # which commits carry .env paths?
    log = subprocess.run(["git", "-C", REPO, "log", "--all", "--oneline", "--follow", "--", ".env"],
                         capture_output=True, text=True).stdout
    log2 = subprocess.run(["git", "-C", REPO, "log", "--all", "--oneline", "--follow", "--", "apps/web/.env"],
                          capture_output=True, text=True).stdout
    print("commits touching .env:", len(log.splitlines()), "| commits touching apps/web/.env:", len(log2.splitlines()))

    print("== ITEM 2: apps/web/.env.example credentialed URL (booleans) ==")
    files = subprocess.run(["git", "-C", REPO, "ls-files"], capture_output=True, text=True).stdout
    ex = get_blob(subprocess.run(["git", "-C", REPO, "rev-parse", "HEAD:apps/web/.env.example"],
                                 capture_output=True, text=True).stdout.strip())
    m = re.search(r"\bpostgres(?:ql)?://([^:\s\"']+):([^@\s\"']+)@([^\s\"'/]+)", ex, re.I)
    if m:
        user, pw, host = m.group(1), m.group(2), m.group(3)
        docs = ""
        import glob
        for f in glob.glob("/home/z/my-project/docs/commercial-launch/*.md"):
            docs += open(f, encoding="utf-8", errors="ignore").read()
        print(f"host_is_supabase_pooler={'supabase.co' in host} | host_is_localhost={'localhost' in host or '127.0.0.1' in host}")
        print(f"pw_is_documented_synthetic={pw in docs} | pw_in_placeholder_set={pw.lower() in {'password','changeme','example','your-password','YOUR_PASSWORD','your_password','postgres'}}")
        print(f"pw_high_entropy={high_entropy_bool(pw)} | user_is_generic={'postgres' == user.lower()}")
        # does the same blob exist in the UPSTREAM remote branches (owner's own repo)?
        for ref in ("sanad-origin/main", "sanad-origin/feat/supabase-postgres"):
            r = subprocess.run(["git", "-C", REPO, "rev-parse", f"{ref}:apps/web/.env.example"],
                               capture_output=True, text=True)
            same = r.returncode == 0 and get_blob(r.stdout.strip()) == ex
            print(f"identical_blob_in_{ref}={same}")

if __name__ == "__main__":
    main()
