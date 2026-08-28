"""Bounded-query regression for the profile-picker read model."""

from sqlalchemy import event

from app.services.user_profile_read_service import list_profile_summaries


def test_profile_summary_query_count_does_not_grow_per_user(
    db_session,
    test_user,
    test_user_french,
    user_card_states,
):
    statements: list[str] = []

    def capture(_connection, _cursor, statement, _parameters, _context, _executemany):
        statements.append(statement)

    event.listen(db_session.bind, 'before_cursor_execute', capture)
    try:
        summaries = list_profile_summaries(db_session)
    finally:
        event.remove(db_session.bind, 'before_cursor_execute', capture)

    assert {item['id'] for item in summaries} >= {str(test_user.id), str(test_user_french.id)}
    assert len(statements) == 4
