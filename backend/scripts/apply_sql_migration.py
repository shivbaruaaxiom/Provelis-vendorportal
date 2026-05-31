from __future__ import annotations

import sys
from pathlib import Path

from sqlalchemy import create_engine

from app.core.config import get_settings


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: python scripts/apply_sql_migration.py <sql-script-name>")
        return 1

    script_name = sys.argv[1]
    script_path = Path(__file__).resolve().parents[1] / "db" / "scripts" / script_name
    if not script_path.exists():
        print(f"SQL migration script not found: {script_path}")
        return 1

    sql_text = script_path.read_text(encoding="utf-8")
    if not sql_text.strip():
        print(f"No SQL statements found in {script_path.name}")
        return 1

    settings = get_settings()
    engine = create_engine(settings.resolved_database_url, future=True)

    with engine.begin() as connection:
        connection.exec_driver_sql(sql_text)

    print(f"Applied migration: {script_path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
