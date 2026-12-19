"""Read-only deployment check. Does not display connection details or chat data."""
import os
from urllib.parse import urlsplit

import psycopg
from dotenv import load_dotenv

from app.neon import configured, keys


def check_database():
    with psycopg.connect(os.environ["NEON_DATABASE_URL"], connect_timeout=10,
                         sslmode="verify-full", sslrootcert="system") as conn:
        conn.execute("SET TRANSACTION READ ONLY")
        conn.execute("SET LOCAL ROLE shiyu_app")
        safe, permissions = conn.execute("""
            SELECT row_security_active('shiyu.conversations'),
                   has_table_privilege('shiyu.conversations','SELECT')
                   AND has_table_privilege('shiyu.conversations','INSERT')
                   AND has_table_privilege('shiyu.conversations','DELETE')
        """).fetchone()
        if not safe or not permissions:
            raise SystemExit("Check shiyu_app grants and row-level security.")
        conn.execute("SELECT id,user_id,name,messages,message_count,created_at "
                     "FROM shiyu.conversations LIMIT 0")


if __name__ == "__main__":
    load_dotenv()
    if not configured():
        raise SystemExit("Missing NEON_DATABASE_URL or NEON_AUTH_URL.")
    try:
        check_database()
    except psycopg.Error:
        raise SystemExit("Database check failed. Check TLS, role and schema.") from None
    print("Database connection, permissions and active row security verified.")
    url = os.environ["NEON_AUTH_URL"].rstrip("/")
    if urlsplit(url).scheme != "https":
        raise SystemExit("NEON_AUTH_URL must use HTTPS.")
    try:
        if not any(k.algorithm_name == "EdDSA" for k in keys(url).get_signing_keys()):
            raise SystemExit("No EdDSA signing key found. Verify Neon Auth settings.")
    except Exception:
        raise SystemExit("Unable to load Neon Auth signing keys.") from None
    print("Neon Auth public signing keys reachable. Verify sign-in separately.")
