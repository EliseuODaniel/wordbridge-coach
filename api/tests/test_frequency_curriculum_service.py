"""Contracts for the licensed frequency-rank curriculum."""

from app.services.frequency_curriculum_service import load_frequency_rows


def test_repository_frequency_curriculum_covers_top_five_thousand_contiguous_ranks():
    rows = load_frequency_rows(max_rank=5000)

    assert len(rows) == 5000
    assert rows[0][:2] == (1, "you")
    assert rows[-1][0] == 5000
    assert [rank for rank, *_ in rows] == list(range(1, 5001))
    assert sum(1 for *_, is_usable in rows if is_usable) >= 4990
