import argparse

from sqlalchemy import inspect
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import engine


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Inspect the configured database and print schemas, tables, and columns.",
    )
    parser.add_argument(
        "--schema",
        default=None,
        help="Inspect only one schema. Defaults to all non-system schemas.",
    )
    parser.add_argument(
        "--details",
        action="store_true",
        help="Print column metadata, primary keys, and foreign keys.",
    )
    return parser


def get_target_schemas(db_engine: Engine, schema: str | None) -> list[str]:
    inspector = inspect(db_engine)
    if schema:
        return [schema]

    system_schemas = {"information_schema"}
    return [
        schema_name
        for schema_name in inspector.get_schema_names()
        if not schema_name.startswith("pg_") and schema_name not in system_schemas
    ]


def print_table_summary(db_engine: Engine, schema: str, include_details: bool) -> None:
    inspector = inspect(db_engine)
    tables = inspector.get_table_names(schema=schema)
    views = inspector.get_view_names(schema=schema)

    print(f"\nSchema: {schema}")
    print(f"Tables: {len(tables)}")
    print(f"Views: {len(views)}")

    if not tables and not views:
        print("  No tables or views found.")
        return

    if tables:
        print("  Table list:")
        for table_name in tables:
            print(f"    - {table_name}")
            if include_details:
                print_table_details(inspector, schema, table_name)

    if views:
        print("  View list:")
        for view_name in views:
            print(f"    - {view_name}")


def print_table_details(inspector, schema: str, table_name: str) -> None:
    columns = inspector.get_columns(table_name, schema=schema)
    primary_key = inspector.get_pk_constraint(table_name, schema=schema)
    foreign_keys = inspector.get_foreign_keys(table_name, schema=schema)

    print("      Columns:")
    for column in columns:
        nullable = "NULL" if column["nullable"] else "NOT NULL"
        print(f"        - {column['name']}: {column['type']} {nullable}")

    constrained_columns = primary_key.get("constrained_columns") or []
    if constrained_columns:
        print(f"      Primary key: {', '.join(constrained_columns)}")
    else:
        print("      Primary key: none")

    if foreign_keys:
        print("      Foreign keys:")
        for foreign_key in foreign_keys:
            local_cols = ", ".join(foreign_key.get("constrained_columns", []))
            remote_schema = foreign_key.get("referred_schema") or schema
            remote_table = foreign_key.get("referred_table")
            remote_cols = ", ".join(foreign_key.get("referred_columns", []))
            print(
                f"        - {local_cols} -> {remote_schema}.{remote_table} ({remote_cols})"
            )
    else:
        print("      Foreign keys: none")


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()

    try:
        schemas = get_target_schemas(engine, args.schema)
        if not schemas:
            print("No user schemas found.")
            return

        print("Database inspection summary")
        for schema in schemas:
            print_table_summary(engine, schema, args.details)
    except SQLAlchemyError as exc:
        print(f"Database inspection failed: {exc}")
        raise SystemExit(1) from exc


if __name__ == "__main__":
    main()
