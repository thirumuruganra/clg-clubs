from fastapi import Request
from sqlalchemy import create_engine, event
from sqlalchemy.exc import InvalidatePoolError
from sqlalchemy.orm import declarative_base
from sqlalchemy.orm import sessionmaker
import os
import logging
import time
from pathlib import Path
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

# Load backend/.env explicitly so uvicorn reload subprocesses resolve env consistently.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def _build_postgres_url() -> str:
    """Build PostgreSQL URL from env vars when DATABASE_URL is not provided."""
    database_url = os.getenv("DATABASE_URL", "").strip()
    if database_url:
        # Some providers use postgres:// while SQLAlchemy expects postgresql://.
        if database_url.startswith("postgres://"):
            return database_url.replace("postgres://", "postgresql://", 1)
        return database_url

    user = os.getenv("POSTGRES_USER", "postgres")
    password = os.getenv("POSTGRES_PASSWORD", "")
    host = os.getenv("POSTGRES_HOST", "localhost")
    port = os.getenv("POSTGRES_PORT", "5432")
    database = os.getenv("POSTGRES_DB", "wavc_app")

    if password:
        return f"postgresql+psycopg2://{user}:{password}@{host}:{port}/{database}"
    return f"postgresql+psycopg2://{user}@{host}:{port}/{database}"

# Database connection
# PostgreSQL URL format: postgresql+psycopg2://user:password@host:port/database
DATABASE_URL = _build_postgres_url()

if not DATABASE_URL.startswith("postgresql"):
    raise RuntimeError(
        "DATABASE_URL must point to PostgreSQL (use postgresql:// or postgresql+psycopg2://)."
    )

# Also the size of the request gate in main.py. Every gated request can hold one
# connection, so the two must stay equal. The production plan allows 20, and every
# worker process gets its own pool, so the Procfile runs exactly one.
DB_POOL_SIZE = 15

# pool_pre_ping would test the connection on every request. Only one that sat unused
# this long is tested, so a database restart is still noticed but a crowd pays nothing.
PING_AFTER_IDLE_SECONDS = 5


def _note_checkin(dbapi_connection, record):
    record.info["returned_at"] = time.monotonic()


def _prepare_checkout(dbapi_connection, record, proxy):
    returned_at = record.info.get("returned_at", time.monotonic())
    try:
        # The last user may have been an AutocommitSession.
        dbapi_connection.autocommit = False
        if time.monotonic() - returned_at > PING_AFTER_IDLE_SECONDS:
            engine.dialect.do_ping(dbapi_connection)
    except engine.dialect.loaded_dbapi.Error as exc:
        # The pool drops every old connection and retries with a new one, like pool_pre_ping.
        raise InvalidatePoolError() from exc


try:
    engine = create_engine(DATABASE_URL, pool_size=DB_POOL_SIZE, max_overflow=0)
    event.listen(engine, "checkin", _note_checkin)
    event.listen(engine, "checkout", _prepare_checkout)
    # Quick test to verify connection
    with engine.connect() as conn:
        pass
    print("Connected to PostgreSQL database")
except Exception:
    logger.exception("Database connection initialization failed")
    raise RuntimeError(
        "Could not connect to PostgreSQL database. "
        "Set valid credentials using DATABASE_URL or POSTGRES_USER/POSTGRES_PASSWORD/POSTGRES_HOST/POSTGRES_PORT/POSTGRES_DB in backend/.env. "
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# For GET requests: no BEGIN and ROLLBACK round trips. Each statement commits by itself,
# so a GET that writes must do it in one statement.
AutocommitSession = sessionmaker(autoflush=False, bind=engine)


@event.listens_for(AutocommitSession, "after_begin")
def _use_autocommit(session, transaction, connection):
    # Not isolation_level="AUTOCOMMIT": psycopg2 sends two SET statements for that.
    connection.connection.dbapi_connection.autocommit = True


Base = declarative_base()

def get_db(request: Request):
    db = AutocommitSession() if request.method == "GET" else SessionLocal()
    try:
        yield db
    finally:
        db.close()
