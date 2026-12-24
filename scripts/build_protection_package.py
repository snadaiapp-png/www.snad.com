#!/usr/bin/env python3
"""SANAD V4.1 §2 — build the reports/screenshots/docs protection package (ZIP).
Contents: acceptance screenshots, commercial-launch docs, V4 acceptance report
(PDF+DOCX), gate/preflight reports, manifest. Verifies: no env files, no
credentialed URLs inside zipped text files. Prints counts/booleans only."""
import zipfile, os, glob, re, hashlib, sys

BASE = "/home/z/my-project"
OUT = os.path.join(BASE, "download", "SANAD-V4.1-reports-screenshots-2026-12-24.zip")

def main():
    shots = sorted(glob.glob(os.path.join(BASE, "download/acceptance-screenshots/*.png")))
    docs = sorted(glob.glob(os.path.join(BASE, "docs/commercial-launch/*.md")))
    gates = sorted(f for f in glob.glob(os.path.join(BASE, "download/*.md")))
    v4pdf = os.path.join(BASE, "download/SANAD-Commercial-Acceptance-Report-V4.pdf")
    v4docx = os.path.join(BASE, "download/SANAD-Commercial-Acceptance-Report-V4.docx")
    manifest_lines = [
        "SANAD WEBSITE — V4.1 WORK-PROTECTION PACKAGE (reports, screenshots, docs)",
        "Created: 2026-12-24 | Directive: FINAL VERSION CONSOLIDATION V4.1 §2",
        f"Acceptance screenshots: {len(shots)} PNG files (desktop+mobile, AR/EN)",
        f"Commercial-launch docs: {len(docs)} MD files",
        f"Gate/preflight reports: {len(gates)} MD files",
        "V4 acceptance report: PDF + DOCX",
        "PRODUCTION=NO-GO | PAYMENTS=OFF | synthetic data only",
        "", "FILE LIST:", "- acceptance-screenshots/ (%d files)" % len(shots),
        "- docs/commercial-launch/ (%d files)" % len(docs),
        "- gate-reports/ (%d files)" % len(gates),
        "- SANAD-Commercial-Acceptance-Report-V4.pdf",
        "- SANAD-Commercial-Acceptance-Report-V4.docx",
    ]
    cred_rx = re.compile(r"\bpostgres(?:ql)?://[^:\s\"'`]+:(?!password|pass|host|user|changeme|example|your)[^@\s\"'`]+@", re.I)
    leaks = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("MANIFEST.txt", "\n".join(manifest_lines))
        for f in shots:
            z.write(f, "acceptance-screenshots/" + os.path.basename(f))
        for f in docs:
            z.write(f, "docs/commercial-launch/" + os.path.basename(f))
        for f in gates:
            z.write(f, "gate-reports/" + os.path.basename(f))
            txt = open(f, errors="ignore").read()
            if cred_rx.search(txt): leaks += 1
        for f in (docs + [v4pdf, v4docx]):
            if f.endswith(".md"):
                txt = open(f, errors="ignore").read()
                if cred_rx.search(txt): leaks += 1
        z.write(v4pdf, "SANAD-Commercial-Acceptance-Report-V4.pdf")
        z.write(v4docx, "SANAD-Commercial-Acceptance-Report-V4.docx")
        names = z.namelist()
    bad = [n for n in names if n.endswith("/.env") or n.endswith("/apps/web/.env") or n.endswith(".db")]
    size = os.path.getsize(OUT)
    h = hashlib.sha256(open(OUT, "rb").read()).hexdigest()
    open(OUT + ".sha256", "w").write(h + "  " + os.path.basename(OUT) + "\n")
    print(f"zip_entries={len(names)} screenshots={len(shots)} docs={len(docs)} gate_reports={len(gates)}")
    print(f"env_or_db_files_in_zip={bad if bad else 'NONE'} credentialed_urls_in_text_entries={leaks}")
    print(f"zip_size_bytes={size}")
    print(f"SHA256 {os.path.basename(OUT)} = {h}")
    with zipfile.ZipFile(OUT) as z:
        print(f"zip_integrity_test={'PASS' if z.testzip() is None else 'FAIL'}")
    print("PACKAGE_VERDICT=" + ("PASS" if (not bad and leaks == 0) else "FAIL"))

if __name__ == "__main__":
    main()
