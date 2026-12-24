#!/usr/bin/env python3
"""SANAD V4.1 §2 — build a SAFE, verifiable git bundle.
Pipeline: mirror-clone (temp) -> drop refs/stash -> strip .env paths from ALL
history -> redact credential in apps/web/.env.example across ALL history ->
verify (tree equality 1:1 outside excluded paths, ODB rescan = 0) -> bundle ->
independent test-clone from the bundle file -> rescan -> checksums.
Prints counts/booleans only. Never prints secret values."""
import subprocess, re, os, sys, hashlib, shutil

SRC = "/home/z/my-project"
MIR = "/tmp/bundle-build.git"
TST = "/tmp/bundle-test.git"
WT  = "/tmp/bundle-worktree-test"
OUT = "/home/z/my-project/download/SANAD-V4.1-git-bundle-2026-12-24.bundle"
EXCLUDE_PATHS = [".env", "apps/web/.env"]
EXAMPLE_PATH = "apps/web/.env.example"
REDACT_MARK = "YOUR_STAGING_PASSWORD_HERE"
PLACEHOLDER_PW = {"password", "pass", "changeme", "example", "your-password", "your_password",
                  REDACT_MARK.lower(), "postgres", "mark", "user", "host", "xxx", "secret"}

def sh(args, cwd=None, inp=None, env=None):
    return subprocess.run(args, cwd=cwd, capture_output=True, text=True, input=inp, env=env)

def cred_url_rx():
    return re.compile(r"\b(postgres(?:ql)?|mysql)://([^:\s\"'`]+):([^@\s\"'`]+)@", re.I)

def sanitized_example(content):
    return cred_url_rx().sub(lambda m: f"{m.group(1)}://{m.group(2)}:{REDACT_MARK}@", content)

def scan_repo(repo):
    shas_out = subprocess.run(["git", "cat-file", "--batch-all-objects",
                               "--batch-check=%(objecttype) %(objectname)"], cwd=repo,
                              capture_output=True, text=True).stdout
    blobs = [l.split()[1] for l in shas_out.splitlines() if l.startswith("blob ")]
    hits = 0
    pats = [re.compile(r"-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY"),
            re.compile(r"\bgh[pos]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b"),
            re.compile(r"\bAKIA[0-9A-Z]{16}\b"), re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")]
    for b in blobs:
        raw = subprocess.run(["git", "cat-file", "blob", b], cwd=repo,
                             capture_output=True).stdout
        txt = raw.decode("utf-8", errors="ignore")
        for p in pats:
            if p.search(txt): hits += 1
        for m in cred_url_rx().finditer(txt):
            if m.group(3).lower() not in PLACEHOLDER_PW:
                hits += 1
    return hits, len(blobs)

def main():
    for d in (MIR, TST, WT):
        if os.path.exists(d): shutil.rmtree(d)
    print("[1] mirror clone (live repo untouched)")
    r = sh(["git", "clone", "--mirror", SRC, MIR])
    assert r.returncode == 0, r.stderr
    stash_gone = sh(["git", "update-ref", "-d", "refs/stash"], cwd=MIR)
    refs = [l.split()[1] for l in sh(["git", "for-each-ref", "--format=%(objecttype) %(refname)"],
                                     cwd=MIR).stdout.splitlines()]
    print(f"    refs_in_mirror={len(refs)} stash_dropped_rc={stash_gone.returncode} (stash preserved in live repo)")

    print("[2] prepare redacted example blob")
    head_ex = sh(["git", "show", f"HEAD:{EXAMPLE_PATH}"], cwd=MIR).stdout
    san = sanitized_example(head_ex)
    p = subprocess.run(["git", "hash-object", "-w", "--stdin"], input=san.encode(),
                       cwd=MIR, capture_output=True)
    REPL_SHA = p.stdout.decode().strip()
    san2 = sh(["git", "cat-file", "blob", REPL_SHA], cwd=MIR).stdout
    safe = all(m.group(3).lower() in PLACEHOLDER_PW for m in cred_url_rx().finditer(san2))
    print(f"    example_had_credentialed_url={bool(cred_url_rx().search(head_ex))} redacted_blob={REPL_SHA[:10]} now_safe={safe}")
    assert safe

    print("[3] rewrite ALL refs: strip env paths + redact example")
    filt = f"""#!/usr/bin/env python3
import subprocess, sys
r = subprocess.run(["git","rm","-r","--cached","--ignore-unmatch",{','.join(repr(x) for x in EXCLUDE_PATHS)}], capture_output=True, text=True)
if r.returncode != 0: sys.exit("rm failed: " + r.stderr)
out = subprocess.run(["git","ls-files","-s"], capture_output=True, text=True).stdout
lines = []
for line in out.splitlines():
    tab = line.rstrip("\\n").split("\\t")
    meta = tab[0].split(" ")
    path = tab[1] if len(tab) > 1 else ""
    if path == {EXAMPLE_PATH!r}:
        meta[1] = {REPL_SHA!r}
    lines.append(" ".join(meta) + "\\t" + path)
inp = "\\n".join(lines) + "\\n"
r2 = subprocess.run(["git","update-index","--index-info"], input=inp, text=True, capture_output=True)
if r2.returncode != 0: sys.exit("update-index failed: " + r2.stderr)
"""
    open("/tmp/index_filter.py", "w").write(filt)
    os.chmod("/tmp/index_filter.py", 0o755)
    env = dict(os.environ, FILTER_BRANCH_SQUELCH_WARNING="1")
    r = subprocess.run(["git", "filter-branch", "--index-filter", "python3 /tmp/index_filter.py",
                        "--prune-empty", "--tag-name-filter", "cat", "--", "--all"],
                       cwd=MIR, capture_output=True, text=True, env=env)
    print("    filter-branch rc =", r.returncode, (r.stderr or "")[-300:] if r.returncode else "")
    assert r.returncode == 0

    print("[4] verify rewritten history (live refs only: --branches --remotes)")
    log_env = sh(["git", "log", "--branches", "--remotes", "--oneline", "--", *EXCLUDE_PATHS], cwd=MIR).stdout
    ENV_COMMITS = len([x for x in log_env.splitlines() if x.strip()])
    print(f"    commits_still_touching_env_paths={ENV_COMMITS}")
    REPL_BLOBS = 0; BAD_EX = 0
    for c in sh(["git", "rev-list", "--branches", "--remotes"], cwd=MIR).stdout.split():
        ls = sh(["git", "ls-tree", c, "--", EXAMPLE_PATH], cwd=MIR).stdout.strip()
        if ls:
            REPL_BLOBS += 1
            if ls.split()[2] != REPL_SHA: BAD_EX += 1
    print(f"    commits_carrying_example={REPL_BLOBS} non_redacted={BAD_EX}")
    excl_args = [".", ":!(exclude).env", ":!(exclude)apps/web/.env", f":!(exclude){EXAMPLE_PATH}"]
    orig_refs = [l.split()[1] for l in sh(["git", "for-each-ref", "--format=%(objecttype) %(refname)",
                                            "refs/original/"], cwd=MIR).stdout.splitlines()]
    DIFFS = 0; COMPARED = 0
    for oref in orig_refs:
        newref = oref.replace("refs/original/", "refs/", 1)
        a = sh(["git", "rev-parse", oref], cwd=MIR).stdout.strip()
        b = sh(["git", "rev-parse", newref], cwd=MIR).stdout.strip()
        if not b: continue
        COMPARED += 1
        d = sh(["git", "diff", "--stat", a, b, "--", *excl_args], cwd=MIR).stdout.strip()
        if d:
            DIFFS += 1
            print(f"    TREE_DIFF {newref}: {d[:150]}")
    print(f"    refs_compared={COMPARED} refs_with_diff_outside_excluded={DIFFS}")
    H1, B1 = scan_repo(MIR)
    print(f"    mirror_odb_blobs={B1} secret_hits={H1}")

    print("[5] drop backup refs + gc + bundle")
    for oref in orig_refs:
        sh(["git", "update-ref", "-d", oref], cwd=MIR)
    sh(["git", "reflog", "expire", "--expire=now", "--all"], cwd=MIR)
    sh(["git", "gc", "--prune=now"], cwd=MIR)
    H2, B2 = scan_repo(MIR)
    print(f"    after_gc_blobs={B2} secret_hits={H2}")
    log_env2 = sh(["git", "log", "--all", "--oneline", "--", *EXCLUDE_PATHS], cwd=MIR).stdout
    print(f"    post_gc_commits_touching_env_paths_any_ref={len([x for x in log_env2.splitlines() if x.strip()])}")
    if os.path.exists(OUT): os.remove(OUT)
    r = sh(["git", "bundle", "create", OUT, "--all"], cwd=MIR)
    assert r.returncode == 0, r.stderr
    v = sh(["git", "bundle", "verify", OUT], cwd=MIR)
    print(f"    bundle_verify_rc={v.returncode} prerequisites={'none' if 'prerequisite' not in v.stdout else 'PRESENT'}")

    print("[6] independent restore test from the bundle FILE")
    r = sh(["git", "clone", "--quiet", "--mirror", OUT, TST])
    assert r.returncode == 0, r.stderr
    heads = [l.split()[1].replace("refs/heads/", "") for l in
             sh(["git", "for-each-ref", "--format=%(objecttype) %(refname)", "refs/heads/"],
                cwd=TST).stdout.splitlines()]
    print(f"    restored_branches={sorted(heads)}")
    H3, B3 = scan_repo(TST)
    print(f"    restored_odb_blobs={B3} secret_hits={H3}")
    r = sh(["git", "clone", "--quiet", "--branch", "main", OUT, WT])
    tracked = len(sh(["git", "ls-files"], cwd=WT).stdout.splitlines())
    env_in_tree = bool(sh(["git", "ls-files", "--", *EXCLUDE_PATHS], cwd=WT).stdout.strip())
    ex_safe = all(m.group(3).lower() in PLACEHOLDER_PW
                  for m in cred_url_rx().finditer(open(os.path.join(WT, EXAMPLE_PATH)).read()))
    sample = os.path.exists(os.path.join(WT, "apps/web/app/page.tsx"))
    docs = os.path.exists(os.path.join(WT, "docs/commercial-launch/00-EXECUTION-STATE.md"))
    shots = len(glob.glob(os.path.join(WT, "download/acceptance-screenshots/*.png"))) if False else len([f for f in os.listdir(os.path.join(WT, "download/acceptance-screenshots")) if f.endswith(".png")])
    print(f"    worktree_clone_rc={r.returncode} tracked_files={tracked} env_files_in_tree={env_in_tree}")
    print(f"    example_safe_in_worktree={ex_safe} sample_app_file={sample} docs_present={docs} screenshots={shots}")

    print("[7] checksums")
    h = hashlib.sha256(open(OUT, "rb").read()).hexdigest()
    print(f"    SHA256 {os.path.basename(OUT)} = {h}")
    print(f"    bundle_size_bytes={os.path.getsize(OUT)}")
    open(OUT + ".sha256", "w").write(h + "  " + os.path.basename(OUT) + "\n")
    OK = (ENV_COMMITS == 0 and BAD_EX == 0 and DIFFS == 0 and H2 == 0 and H3 == 0
          and not env_in_tree and ex_safe and sample and docs and shots > 0)
    print("BUNDLE_SAFETY_VERDICT=" + ("PASS" if OK else "FAIL"))
    sys.exit(0 if OK else 1)

import glob
if __name__ == "__main__":
    main()
