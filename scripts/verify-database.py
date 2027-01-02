#!/usr/bin/env python3
"""Verify migrations and authorization in a disposable local PostgreSQL cluster."""
from pathlib import Path
import os
import shutil
import subprocess
import tempfile


project = Path(__file__).resolve().parents[1]
pg_bin = Path(os.environ.get("PG_BIN", "/usr/lib/postgresql/16/bin"))
if not (pg_bin / "initdb").is_file():
    found = shutil.which("initdb")
    if not found:
        raise SystemExit("Install PostgreSQL server tools or set PG_BIN to their directory.")
    pg_bin = Path(found).parent

root = Path(tempfile.mkdtemp(prefix="jay-pos-database-test-"))
socket = root / "socket"
socket.mkdir()
psql = [str(pg_bin / "psql"), "-h", str(socket), "-p", "55439", "-d", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1"]


def run(args, show_checks=False, **kwargs):
    result = subprocess.run(args, text=True, capture_output=True, **kwargs)
    if result.returncode:
        raise RuntimeError(result.stdout + result.stderr)
    if show_checks:
        for line in result.stderr.splitlines():
            if "NOTICE:  PASS:" in line:
                print(line.split("NOTICE:  ", 1)[1])
    return result.stdout


started = False
try:
    run([str(pg_bin / "initdb"), "-D", str(root / "data"), "-A", "trust", "--no-locale"])
    with (root / "data" / "postgresql.conf").open("a") as config:
        config.write("\nfsync = off\nsynchronous_commit = off\nfull_page_writes = off\n")
    run([str(pg_bin / "pg_ctl"), "-D", str(root / "data"), "-l", str(root / "postgres.log"), "-o", f"-k {socket} -p 55439 -h ''", "-w", "start"])
    started = True
    # Only the Auth interfaces referenced by the migrations are emulated here.
    # GoTrue login and the deployed Edge gateway require separate live checks.
    run(psql, input="""
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
      CREATE TABLE auth.users (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), email TEXT, phone TEXT, raw_user_meta_data JSONB DEFAULT '{}');
      CREATE FUNCTION auth.jwt() RETURNS JSONB LANGUAGE SQL STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
      CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE SQL STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), auth.jwt()->>'sub')::uuid $$;
      CREATE FUNCTION auth.role() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.jwt()->>'role') $$;
    """)
    run(psql + ["-f", str(project / "supabase_init.sql")])
    run(psql, input="INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-000000000001','pkor2003@gmail.com');")
    migrations = sorted((project / "supabase" / "migrations").glob("*.sql"))
    for migration in migrations:
        run(psql + ["-f", str(migration)])
        print("PASS", migration.name, flush=True)
    run(psql + ["-f", str(project / "supabase" / "tests" / "billing_and_tenant_isolation.sql")], show_checks=True)
    run(psql + ["-f", str(project / "supabase" / "tests" / "password_reset_otp.sql")], show_checks=True)
    run(psql + ["-f", str(project / "supabase" / "tests" / "business_workflows.sql")], show_checks=True)
    run(psql + ["-f", str(project / "supabase" / "tests" / "scale_counter_security.sql")], show_checks=True)
    run(psql + ["-f", str(project / "supabase" / "tests" / "demo_cleanup.sql")], show_checks=True)
    run(psql + ["-f", str(project / "supabase" / "tests" / "live_manual_billing_smoke.sql")])
    print("PASS rollback-only live billing smoke script")
    print(f"PASS base schema, {len(migrations)} migrations, and database regression checks")
finally:
    if started:
        run([str(pg_bin / "pg_ctl"), "-D", str(root / "data"), "-m", "fast", "-w", "stop"])
    print(f"Stopped test database; diagnostic files: {root}")
