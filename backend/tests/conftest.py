import os

import psycopg
from psycopg.conninfo import conninfo_to_dict, make_conninfo

test_dsn = os.environ.get("TEST_DATABASE_URL")
if test_dsn:
    if conninfo_to_dict(test_dsn).get("dbname") != "payments_test":
        raise RuntimeError("Integration checks require the dedicated payments_test database")
    with psycopg.connect(make_conninfo(test_dsn, dbname="postgres"), autocommit=True) as conn:
        if not conn.execute("SELECT 1 FROM pg_database WHERE datname='payments_test'").fetchone():
            conn.execute("CREATE DATABASE payments_test")
    os.environ["DATABASE_URL"] = test_dsn