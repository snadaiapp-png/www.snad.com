#!/usr/bin/env python3
"""SANAD preflight — read-only live connection test via DATABASE_URL (pooler).
Proves: connection, PG version, current db/user, server addr class, TLS,
_prisma_migrations presence, SANAD tables + RLS, Supabase fingerprints.
No secrets printed; password percent-decoding handled in memory only.
"""
import os, ssl, re, ipaddress, sys
from urllib.parse import urlparse, unquote

ENV_FILES = ["/home/z/my-project/apps/web/.env", "/home/z/my-project/.env"]

def eff(name):
    if os.environ.get(name, "").strip():
        return os.environ[name]
    for f in ENV_FILES:
        try:
            for line in open(f):
                if line.strip().startswith(name + "="):
                    return line.split("=", 1)[1].strip().strip('"').strip("'")
        except FileNotFoundError:
            pass
    return ""

def addr_class(ip):
    if not ip: return "NULL (unix socket / pooled context)"
    a = ipaddress.ip_address(str(ip).split("/")[0])  # strip /NN subnet suffix
    scope = "private" if a.is_private else "public"
    fam = "IPv4" if a.version == 4 else "IPv6"
    return f"{fam} / {scope}"

def main():
    url = eff("DATABASE_URL")
    if not url.lower().startswith(("postgres://", "postgresql://")):
        print("DATABASE_URL not PostgreSQL — abort"); sys.exit(1)
    p = urlparse(url)
    user, password = unquote(p.username or ""), unquote(p.password or "")
    host, port, db = p.hostname, p.port or 5432, (p.path or "/postgres").lstrip("/")
    import pg8000.dbapi as pg
    out = {}
    ctx = ssl.create_default_context()
    try:
        conn = pg.connect(host=host, port=port, database=db, user=user, password=password,
                          ssl_context=ctx, timeout=20)
        tls = "TLS verified (cert + hostname)"
    except ssl.SSLError:
        ctx2 = ssl.create_default_context(); ctx2.check_hostname = False; ctx2.verify_mode = ssl.CERT_NONE
        conn = pg.connect(host=host, port=port, database=db, user=user, password=password,
                          ssl_context=ctx2, timeout=20)
        tls = "TLS encrypted (hostname verification relaxed)"
    cur = conn.cursor()
    print("== READ-ONLY LIVE CONNECTION TEST (via DATABASE_URL / session pooler) ==")
    print(f"connection established: YES")
    print(f"TLS: {tls}")
    cur.execute("SELECT version()"); ver = cur.fetchone()[0]
    m = re.match(r"PostgreSQL ([\d.]+)", ver)
    print(f"PostgreSQL version: {m.group(1) if m else ver.split(',')[0]}")
    cur.execute("SELECT current_database()"); print(f"current database: {cur.fetchone()[0]}")
    cur.execute("SELECT current_user"); print(f"current user: {cur.fetchone()[0]}")
    cur.execute("SELECT inet_server_addr()::text, inet_client_addr()::text")
    srv, cli = cur.fetchone()
    print(f"server address classification: {addr_class(srv)}")
    print(f"client address classification: {addr_class(cli)}")
    cur.execute("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")
    row = cur.fetchone()
    if row: print(f"pg_stat_ssl.ssl: {bool(row[0])}")
    # _prisma_migrations (read-only)
    cur.execute("""SELECT EXISTS (SELECT 1 FROM information_schema.tables
                   WHERE table_schema='public' AND table_name='_prisma_migrations')""")
    exists = cur.fetchone()[0]
    print(f"_prisma_migrations exists: {'YES' if exists else 'NO'}")
    if exists:
        cur.execute("SELECT migration_name, finished_at IS NOT NULL FROM _prisma_migrations ORDER BY migration_name")
        rows = cur.fetchall()
        print(f"applied migrations: {len(rows)}")
        for name, done in rows:
            print(f"  - {name} [{applied if (applied:=done) else 'NOT-FINISHED'}]")
    # SANAD tables + RLS (read-only)
    cur.execute("SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
    tables = cur.fetchall()
    rls_on = sum(1 for _, r in tables if r)
    print(f"public tables: {len(tables)} | RLS enabled on: {rls_on}")
    print("table names: " + ", ".join(t for t, _ in tables))
    # Supabase managed schemas (fingerprint)
    cur.execute("""SELECT nspname FROM pg_namespace
                   WHERE nspname IN ('auth','storage','realtime','supabase_functions') ORDER BY 1""")
    print("supabase managed schemas: " + (", ".join(r[0] for r in cur.fetchall()) or "NONE"))
    # expected tables from PR-branch init migration for target comparison
    try:
        init_sql = open("/home/z/my-project/apps/web/prisma/migrations/20251222000000_init/migration.sql").read()
        expected = set()
        for m in re.finditer(r'CREATE TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)', init_sql, re.I):
            t = m.group(1).strip('"').strip("'")
            expected.add(t.split('.')[-1].strip('"').strip("'"))
        actual = set(t for t, _ in tables)
        missing = sorted(expected - actual)
        extra = sorted(actual - expected - {"_prisma_migrations"})
        print(f"expected by init migration: {len(expected)} tables | missing in DB: {len(missing)} {missing[:5]} | unexpected extras: {len(extra)} {extra[:5]}")
    except FileNotFoundError:
        print("init migration file not readable for comparison")
    cur.close(); conn.close()
    print("NO writes performed (all statements read-only catalog/data SELECTs)")

if __name__ == "__main__":
    main()
