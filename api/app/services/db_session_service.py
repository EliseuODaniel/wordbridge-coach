"""Transaction helpers for sessions that span asynchronous waits."""


def configure_long_lived_session(db) -> None:
    """Preserve loaded scalar attributes when short transactions commit."""
    if hasattr(db, "expire_on_commit"):
        db.expire_on_commit = False


def complete_read_transaction(db) -> None:
    """Release a synchronous SQLAlchemy connection before an async wait."""
    commit = getattr(db, "commit", None)
    if callable(commit):
        commit()


def rollback_transaction(db) -> None:
    rollback = getattr(db, "rollback", None)
    if callable(rollback):
        rollback()
