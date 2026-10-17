from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

settings = get_settings()

# Apply the configured schema as the connection search_path. Default "public"
# leaves behavior unchanged; setting DB_SCHEMA=vendor_portal (the nexus-core
# migration target) makes every connection resolve unqualified names to
# vendor_portal first, then public (for shared extensions like citext/pgcrypto).
_connect_args: dict = {}
_schema = settings.db_schema.strip()
if _schema and _schema != "public":
    _connect_args["options"] = f"-csearch_path={_schema},public"

engine = create_engine(
    settings.resolved_database_url,
    echo=settings.debug,
    future=True,
    pool_pre_ping=True,
    pool_recycle=300,
    connect_args=_connect_args,
)

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    class_=Session,
)


def get_db_session() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def check_database_connection() -> tuple[bool, str]:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True, "Database connection successful."
    except SQLAlchemyError as exc:
        return False, str(exc)
