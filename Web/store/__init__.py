import logging
import os
from contextlib import contextmanager

from sqlalchemy import String, create_engine, event, inspect, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.orm import sessionmaker

from .labdata import dump_labdata, load_labdata, restamp, site_stamp
from .models import Base, Node, Site, Zone

log = logging.getLogger("atlas.data.store")

DEFAULT_DB_URL = "sqlite:////data/atlas.db"
_SQLITE_BUSY_TIMEOUT_MS = 5000
_MIGRATE_LOCK_TIMEOUT_S = 30.0
_SQLITE_FOREIGN_KEYS = True

_engine = None
_engine_url = None
_session_factory = None


def default_db_url():
    import settings
    path = os.path.join(settings.data_dir(), "atlas.db")
    return URL.create("sqlite", database=path.replace("\\", "/")).render_as_string(hide_password=False)


def db_url():
    return os.environ.get("ATLAS_DB_URL") or default_db_url()


def sqlite_path(url=None):
    try:
        u = make_url(url or db_url())
    except Exception:
        return None
    if u.get_backend_name() != "sqlite":
        return None
    db = u.database
    if not db or db == ":memory:":
        return None
    return db


def _chmod_0600(path):
    if path and os.path.isfile(path):
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass


def _attach_sqlite_pragmas(engine):
    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_conn, _conn_record):
        cur = dbapi_conn.cursor()
        try:
            cur.execute("PRAGMA journal_mode = DELETE")
            cur.execute(f"PRAGMA busy_timeout = {int(_SQLITE_BUSY_TIMEOUT_MS)}")
            if _SQLITE_FOREIGN_KEYS:
                cur.execute("PRAGMA foreign_keys = ON")
        finally:
            cur.close()


def get_engine():
    global _engine, _engine_url, _session_factory
    url = db_url()
    if _engine is None or url != _engine_url:
        if _engine is not None:
            _engine.dispose()
        path = sqlite_path(url)
        connect_args = {}
        is_sqlite = False
        try:
            is_sqlite = make_url(url).get_backend_name() == "sqlite"
        except Exception:
            is_sqlite = url.startswith("sqlite:")
        if is_sqlite:
            if path:
                os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
            connect_args["timeout"] = max(0.05, _SQLITE_BUSY_TIMEOUT_MS / 1000.0)
        _engine = create_engine(url, future=True, connect_args=connect_args)
        if is_sqlite:
            _attach_sqlite_pragmas(_engine)
        _engine_url = url
        _session_factory = sessionmaker(bind=_engine, future=True, expire_on_commit=False)
    return _engine


@contextmanager
def session_scope():
    get_engine()
    session = _session_factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def _alembic_config():
    from alembic.config import Config
    web_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cfg = Config(os.path.join(web_dir, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(web_dir, "migrations"))
    cfg.set_main_option("sqlalchemy.url", db_url().replace("%", "%%"))
    return cfg


def _matches_head_schema(engine):
    insp = inspect(engine)
    have_tables = set(insp.get_table_names())
    for tname, table in Base.metadata.tables.items():
        if tname not in have_tables:
            return False
        have_cols = {c["name"]: c for c in insp.get_columns(tname)}
        for col in table.columns:
            actual = have_cols.get(col.name)
            if actual is None:
                return False
            if isinstance(col.type, String) and col.type.length is not None:
                actual_len = getattr(actual.get("type"), "length", None)
                if actual_len is not None and actual_len != col.type.length:
                    return False
    return True


def _lock_path_for(url):
    path = sqlite_path(url)
    if path:
        return os.path.abspath(path) + ".migrate.lock"
    import settings
    return os.path.join(settings.data_dir(), "atlas.db.migrate.lock")


def ensure_schema(lock_timeout=_MIGRATE_LOCK_TIMEOUT_S):
    from alembic import command
    from alembic.script import ScriptDirectory
    from alembic.util.exc import CommandError
    from filelock import LockTimeout, exclusive

    url = db_url()
    db_file = sqlite_path(url)
    lock_path = _lock_path_for(url)
    os.makedirs(os.path.dirname(os.path.abspath(lock_path)) or ".", exist_ok=True)
    if db_file:
        os.makedirs(os.path.dirname(os.path.abspath(db_file)) or ".", exist_ok=True)

    try:
        with exclusive(lock_path, timeout=lock_timeout):
            engine = get_engine()
            cfg = _alembic_config()
            script = ScriptDirectory.from_config(cfg)
            head = script.get_current_head()

            insp = inspect(engine)
            have_tables = set(insp.get_table_names())

            if "alembic_version" in have_tables:
                with engine.connect() as conn:
                    revs = [r[0] for r in conn.execute(text("SELECT version_num FROM alembic_version"))]
                for rev in revs:
                    try:
                        script.get_revision(rev)
                    except (CommandError, KeyError) as e:
                        raise RuntimeError(
                            f"Database schema revision {rev!r} is newer than this version of "
                            f"Atlas knows (head is {head!r}); refusing to start. Restore the "
                            "pre-upgrade backup before rolling back."
                        ) from e
                if revs == [head]:
                    _chmod_0600(db_file)
                    return head
            elif have_tables & set(Base.metadata.tables):
                if not _matches_head_schema(engine):
                    raise RuntimeError(
                        "Existing database tables do not match the expected schema and have no "
                        "alembic_version record; refusing to guess a revision."
                    )
                with engine.begin() as conn:
                    cfg.attributes["connection"] = conn
                    command.stamp(cfg, "head")
                _chmod_0600(db_file)
                return head

            with engine.begin() as conn:
                cfg.attributes["connection"] = conn
                command.upgrade(cfg, "head")
            _chmod_0600(db_file)
            return head
    except LockTimeout as e:
        raise RuntimeError(
            f"Could not acquire the database migration lock within {int(lock_timeout)} seconds; "
            "refusing to start."
        ) from e


def init_db(engine=None):
    from alembic import command
    eng = engine or get_engine()
    Base.metadata.create_all(eng)
    cfg = _alembic_config()
    with eng.begin() as conn:
        cfg.attributes["connection"] = conn
        command.stamp(cfg, "head")
    if engine is None:
        _chmod_0600(sqlite_path())


def _sqlite_ro_uri(path):
    from urllib.parse import quote
    abs_p = os.path.abspath(path).replace("\\", "/")
    if abs_p.startswith("//"):
        return "file:////" + quote(abs_p.lstrip("/"), safe="/:") + "?mode=ro"
    if os.name == "nt":
        return "file:///" + quote(abs_p.lstrip("/"), safe="/:") + "?mode=ro"
    return "file:" + quote(abs_p, safe="/:") + "?mode=ro"


def sqlite_has_seeded_site(url=None):
    import json
    import sqlite3

    path = sqlite_path(url)
    if not path or not os.path.isfile(path):
        return False
    try:
        if os.path.getsize(path) == 0:
            return False
    except OSError:
        return False
    try:
        con = sqlite3.connect(_sqlite_ro_uri(path), uri=True, timeout=1.0)
        try:
            has_sites = con.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='sites'"
            ).fetchone()
            if not has_sites:
                return False
            for dv, sj in con.execute("SELECT data_version, settings_json FROM sites"):
                if (dv or 0) > 0:
                    return True
                if sj:
                    try:
                        parsed = json.loads(sj) if isinstance(sj, str) else sj
                    except ValueError:
                        parsed = {}
                    if isinstance(parsed, dict) and not parsed.get("_unseeded"):
                        return True
            return False
        finally:
            con.close()
    except sqlite3.Error:
        return False


def backup_sqlite(dest, url=None):
    import sqlite3

    src = sqlite_path(url)
    if not src:
        raise ValueError("backup only supports a file-backed SQLite database URL.")
    if not os.path.isfile(src):
        raise ValueError(f"database file does not exist: {src}")
    if os.path.exists(dest):
        raise ValueError(f"destination already exists: {dest}")
    os.makedirs(os.path.dirname(os.path.abspath(dest)) or ".", exist_ok=True)

    src_con = sqlite3.connect(_sqlite_ro_uri(src), uri=True, timeout=5.0)
    try:
        dst_con = sqlite3.connect(dest)
        try:
            src_con.backup(dst_con)
        finally:
            dst_con.close()
    finally:
        src_con.close()
    _chmod_0600(dest)
    return os.path.getsize(dest)


def reset_engine_for_tests():
    global _engine, _engine_url, _session_factory
    if _engine is not None:
        _engine.dispose()
    _engine = _engine_url = _session_factory = None
    try:
        import labdata
        labdata.clear_db_seeded_cache()
    except ImportError:
        pass
