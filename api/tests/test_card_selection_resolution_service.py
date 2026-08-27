from types import SimpleNamespace

from app.services.card_selection_resolution_service import get_review_card


def test_review_rotation_preserves_the_due_scheduler_card():
    word = SimpleNamespace(id="word-1")
    due_card = SimpleNamespace(id="card-due")
    due_state = SimpleNamespace(card=due_card)
    variant = SimpleNamespace(id="sentence-variant")
    captured = {}

    class Progression:
        def pick_best_review_word(self, user_id, words):
            assert user_id == "user-1"
            assert words == [word]
            return word

        def get_sentence_for_word(self, *args, **kwargs):
            return variant

        def record_card_shown(self, user_id, is_new_card):
            captured["shown"] = (user_id, is_new_card)

    class Selector:
        progression_service = Progression()

        def _build_card_context(self, user_id, selected_word, sentence, **kwargs):
            captured.update(kwargs)
            return {"card_id": kwargs["scheduler_card"].id, "sentence_id": sentence.id}

    result = get_review_card(
        Selector(),
        "user-1",
        [(word, due_state)],
        "lingvist",
    )

    assert result == {"card_id": "card-due", "sentence_id": "sentence-variant"}
    assert captured["scheduler_card"] is due_card
    assert captured["shown"] == ("user-1", False)
