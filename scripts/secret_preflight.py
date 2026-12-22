#!/usr/bin/env python3
"""SANAD — SECRET STORE PROVISIONING PREFLIGHT (read-only).

Prints ONLY: PRESENT/MISSING, scheme classification, host/port/database,
config-based Supabase linkage, safe live-query evidence, verdict.
Never prints secret values, their fragments, or their lengths.
"""
import os, re, sys, socket, ssl
from urllib.parse import urlparse

ENV_FILES = ["/home/z/my-project/apps/web/.env", "/home/z/my-project/.env"]
NAMES = ["SANAD_INITIAL_ADMIN_PASSWORD", "DATABASE_URL", "DIRECT_URL"]
EXPECTED_REF = "jehditqhwyprirknnylk"

def load_env_file(path):
    vals = {}
    try:
        with open(path) as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                vals[k.strip()] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    return vals

def effective(name):
    """Runtime-effective value: process env wins, else app env file, else root env file."""
    if os.environ.get(name, "").strip():
        return os.environ[name]
    for f in ENV_FILES:
        v = load_env_file(f).get(name, "")
        if v.strip():
            return v
    return ""

def classify(url):
    if not url:
        return "INVALID/UNKNOWN"
    u = url.lower()
    if u.startswith("postgres://") or u.startswith("postgresql://"):
        return "POSTGRESQL"
    if u.startswith("file:"):
        return "SQLITE"
    return "INVALID/UNKNOWN"

def parse_pg(url):
    """Return host, port, database only — never user/password/query."""
    try:
        p = urlparse(url)
        host = p.hostname or ""
        port = p.port or 5432
        db = (p.path or "").lstrip("/") or ""
        if not host or not db:
            return None
        return {"host": host, "port": port, "database": db}
    except Exception:
        return None

def live_query(pginfo):
    """Safe read-only live proof. Returns dict of allowed facts only."""
    out = {"attempted": False, "connected": False, "ssl": None,
           "database": None, "server_family": None, "server_version_short": None,
           "supabase_schemas": [], "failure_class": None, "tls_note": None}
    addrs = set()
    try:
        for rec in socket.getaddrinfo(pginfo["host"], pginfo["port"], proto=socket.IPPROTO_TCP):
            addrs.add(rec[4][0])
    except Exception:
        pass
    if not addrs:
        out["failure_class"] = "DNS_RESOLUTION_FAILED"
        return out
    out["address_family"] = "IPv6" if any(":" in a for a in addrs) else "IPv4"
    try:
        import pg8000.dbapi as pg  # noqa
    except Exception:
        try:
            import subprocess
            subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "pg8000"],
                           check=True, timeout=120)
            import importlib
            pg = importlib.import_module("pg8000.dbapi")
        except Exception:
            out["failure_class"] = "PG_CLIENT_UNAVAILABLE"
            return out
    out["attempted"] = True
    # credentials come from the runtime env file only — never logged
    url = effective("DATABASE_URL")
    p = urlparse(url)
    user = p.username or ""
    password = p.password or ""
    ctx = ssl.create_default_context()
    try:
        conn = pg.connect(host=pginfo["host"], port=pginfo["port"],
                          database=pginfo["database"], user=user, password=password,
                          ssl_context=ctx, timeout=15)
        out["ssl"] = True
        out["tls_note"] = "TLS with certificate + hostname verification"
    except ssl.SSLError:
        try:
            ctx2 = ssl.create_default_context()
            ctx2.check_hostname = False
            ctx2.verify_mode = ssl.CERT_NONE  # still an encrypted transport
            conn = pg.connect(host=pginfo["host"], port=pginfo["port"],
                              database=pginfo["database"], user=user, password=password,
                              ssl_context=ctx2, timeout=15)
            out["ssl"] = True
            out["tls_note"] = "TLS encrypted, hostname verification skipped"
        except Exception as e2:
            out["failure_class"] = f"CONNECT_FAILED ({type(e2).__name__})"
            return out
    except Exception as e:
        out["failure_class"] = f"CONNECT_FAILED ({type(e).__name__})"
        return out
    try:
        cur = conn.cursor()
        cur.execute("SELECT current_database()")
        out["database"] = cur.fetchone()[0]
        cur.execute("SELECT version()")
        ver = cur.fetchone()[0]
        m = re.match(r"(PostgreSQL [\d.]+)", ver)
        out["server_family"] = m.group(1) if m else "PostgreSQL"
        out["server_version_short"] = out["server_family"]
        cur.execute("""SELECT nspname FROM pg_namespace
                       WHERE nspname IN ('auth','storage','realtime','supabase_functions')
                       ORDER BY nspname""")
        out["supabase_schemas"] = [r[0] for r in cur.fetchall()]
        cur.execute("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")
        row = cur.fetchone()
        if row is not None:
            out["ssl"] = bool(row[0])
        cur.close()
        conn.close()
        out["connected"] = True
    except Exception as e:
        out["failure_class"] = f"QUERY_FAILED ({type(e).__name__})"
    return out

def main():
    print("== SANAD SECRET PREFLIGHT (no secret values are printed) ==\n")
    results = {}
    print("-- 1) PRESENCE IN RUNTIME --")
    for n in NAMES:
        v = effective(n)
        results[n] = "PRESENT" if v.strip() else "MISSING"
        print(f"{n} = {results[n]}")

    print("\n-- 2) SCHEME CLASSIFICATION --")
    cls = {}
    for n in ["DATABASE_URL", "DIRECT_URL"]:
        v = effective(n)
        cls[n] = classify(v)
        print(f"{n} -> {cls[n]}")

    print("\n-- 3) CONNECTION CONFIGURATION (host/port/database only; no username, no password, no query) --")
    parsed = {}
    for n in ["DATABASE_URL", "DIRECT_URL"]:
        if cls[n] == "POSTGRESQL":
            info = parse_pg(effective(n))
            parsed[n] = info
            if info:
                print(f"{n} -> host={info['host']} port={info['port']} database={info['database']}")
            else:
                print(f"{n} -> UNPARSABLE (treated as INVALID/UNKNOWN)")
                cls[n] = "INVALID/UNKNOWN"

    print("\n-- 4) SUPABASE PROJECT LINKAGE (from actual connection configuration, NOT DNS alone) --")
    target = parsed.get("DATABASE_URL") or parsed.get("DIRECT_URL")
    if target:
        h = target["host"].lower()
        ref_in_host = EXPECTED_REF in h
        supabase_domain = h.endswith(".supabase.co") or h.endswith(".supabase.com")
        linkage = ref_in_host and supabase_domain
        print(f"expected ref embedded in hostname: {'YES' if ref_in_host else 'NO'}")
        print(f"supabase-managed domain: {'YES' if supabase_domain else 'NO'}")
        print(f"CONFIG LINKAGE = {'CONFIRMED' if linkage else 'MISMATCH'}")
        same = (parsed.get("DATABASE_URL") and parsed.get("DIRECT_URL")
                and parsed["DATABASE_URL"]["host"] == parsed["DIRECT_URL"]["host"]
                and parsed["DATABASE_URL"]["database"] == parsed["DIRECT_URL"]["database"])
        print(f"DATABASE_URL and DIRECT_URL point to same target host/database: {'YES' if same else 'NO'}")
    else:
        print("CONFIG LINKAGE = UNVERIFIABLE (no parsable PostgreSQL target)")

    print("\n-- 5) SAFE LIVE QUERY (read-only catalog statements only) --")
    if cls.get("DATABASE_URL") == "POSTGRESQL" and target:
        lq = live_query(target)
        for k in ("attempted","connected","ssl","tls_note","address_family","database",
                  "server_family","server_version_short","supabase_schemas","failure_class"):
            if lq.get(k) not in (None, False, []):
                print(f"{k}: {lq[k]}")
        if lq.get("connected"):
            print("supabase-only schemas present: " + (", ".join(lq["supabase_schemas"]) if lq["supabase_schemas"] else "NONE"))
            print("LIVE TARGET IDENTITY = " + ("SUPABASE PROJECT CONFIRMED" if lq["supabase_schemas"] else "POSTGRESQL REACHED (supabase schemas not found)"))
        else:
            print(f"LIVE TARGET IDENTITY = NOT PROVEN THIS RUN ({lq.get('failure_class') or 'not attempted'})")
    else:
        print("SKIPPED (no PostgreSQL target configured)")

    print("\n-- 6) VERDICT --")
    cond1 = results["SANAD_INITIAL_ADMIN_PASSWORD"] == "PRESENT"
    cond2 = results["DATABASE_URL"] == "PRESENT" and cls["DATABASE_URL"] == "POSTGRESQL"
    cond3 = results["DIRECT_URL"] == "PRESENT" and cls["DIRECT_URL"] == "POSTGRESQL"
    missing = []
    if not cond1: missing.append("SANAD_INITIAL_ADMIN_PASSWORD = PRESENT required")
    if not cond2: missing.append("DATABASE_URL = PRESENT/POSTGRESQL required")
    if not cond3: missing.append("DIRECT_URL = PRESENT/POSTGRESQL required")
    if cond1 and cond2 and cond3:
        print("SECRET PREFLIGHT = PASS")
    else:
        print("SECRET PREFLIGHT = BLOCKED")
        for m in missing:
            print(f"  remaining: {m}")
    print("\nno bootstrap, no migrations, no seed, no DB writes, no git operations performed")

if __name__ == "__main__":
    main()
