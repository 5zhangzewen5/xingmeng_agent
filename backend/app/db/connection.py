from pathlib import Path

from sqlalchemy import create_engine, event, inspect, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

REQUIRED_TABLES = {
    "users",
    "auth_sessions",
    "analysis_records",
    "analysis_requests",
    "privacy_requests",
    "rate_limit_events",
    "admin_audit_logs",
}


class Database:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.engine = create_engine(
            f"sqlite+pysqlite:///{path.as_posix()}",
            connect_args={"timeout": 5.0, "check_same_thread": False},
            pool_pre_ping=True,
        )
        self.session_factory = sessionmaker(
            bind=self.engine,
            class_=Session,
            expire_on_commit=False,
        )
        event.listen(self.engine, "connect", self._configure_connection)

    @staticmethod
    def _configure_connection(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys = ON")
        cursor.execute("PRAGMA busy_timeout = 5000")
        cursor.close()

    def new_session(self) -> Session:
        return self.session_factory()

    def initialize(self) -> None:
        if not self.path.is_file():
            raise RuntimeError(f"数据库文件不存在: {self.path}")

        with self.engine.connect() as connection:
            connection.exec_driver_sql("PRAGMA journal_mode = WAL")
            integrity = connection.execute(text("PRAGMA quick_check")).scalar_one()
            if integrity != "ok":
                raise RuntimeError("数据库完整性检查失败")

        tables = set(inspect(self.engine).get_table_names())
        missing = REQUIRED_TABLES - tables
        if missing:
            raise RuntimeError(f"数据库缺少必需数据表: {', '.join(sorted(missing))}")

    def is_healthy(self) -> bool:
        try:
            with self.engine.connect() as connection:
                return connection.execute(select(1)).scalar_one() == 1
        except SQLAlchemyError:
            return False

    def dispose(self) -> None:
        self.engine.dispose()
