"""Contracts for the licensed frequency-rank curriculum."""

from app.services.frequency_curriculum_service import load_frequency_rows, load_ngsl_rows


def test_repository_frequency_curriculum_covers_top_five_thousand_contiguous_ranks():
    rows = load_frequency_rows(max_rank=5000)

    assert len(rows) == 5000
    assert rows[0][:2] == (1, "the")
    assert rows[-1][0] == 5000
    assert [rank for rank, *_ in rows] == list(range(1, 5001))
    assert all(is_usable for *_, is_usable in rows)
    assert [word for _, word, *_ in rows[:10]] == load_ngsl_rows()[:10]
    assert "fuck" not in {word for _, word, *_ in rows}
