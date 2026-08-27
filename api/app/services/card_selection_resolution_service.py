"""Card resolution helpers extracted from CardSelectionService."""

from __future__ import annotations

import random
from typing import TYPE_CHECKING, Any, Dict, Literal, Optional

from sqlalchemy import and_, func

from app.models import Sentence, Word, WordFrequency
from app.services.lingvist_difficulty_service import choose_frequency_ordered_new_word
from app.services.content_quality_service import DELIVERABLE_QUALITY_STATUS_VALUES
from app.services.card_selection_fallback_service import (
    find_any_eligible_card as _find_any_eligible_card_service,
    get_card_review_state as _get_card_review_state_service,
)
from app.services.card_selection_query_service import (
    get_due_relearn_candidate as _get_due_relearn_candidate_service,
)

if TYPE_CHECKING:
    from app.models import UserFrequencyProgress
    from app.services.card_selection import CardSelectionService


def build_selected_card(
    selector: 'CardSelectionService',
    user_id: str,
    word: Word,
    *,
    is_new: bool,
    selection_mode: Literal["spec4", "lingvist"],
    exclude_card_id: Optional[str] = None,
    scheduler_card=None,
) -> Optional[Dict[str, Any]]:
    """Resolve sentence, build payload, and record the card in session stats."""
    sentence = selector.progression_service.get_sentence_for_word(
        user_id,
        word.id,
        exclude_card_id,
        use_lingvist_profile=selection_mode == 'lingvist',
    )
    if sentence is None:
        return None
    card_context = selector._build_card_context(
        user_id,
        word,
        sentence,
        is_new=is_new,
        scheduler_card=scheduler_card,
    )
    selector.progression_service.record_card_shown(user_id, is_new_card=is_new)
    return card_context


def get_random_new_card(
    selector: 'CardSelectionService',
    user_id: str,
    progress: 'UserFrequencyProgress',
    selection_mode: Literal["spec4", "lingvist"],
    exclude_card_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Get the next Lingvist new card in frequency order with small lookahead variety."""
    user, target_lang = selector._get_user_and_target_language(user_id)
    if not target_lang:
        return None

    max_rank = min(progress.current_window_end_rank, progress.word_goal_rank)
    if selection_mode == 'lingvist':
        profile = selector.progression_service.get_lingvist_difficulty_profile(user_id)
        has_eligible_sentence = selector.db.query(Sentence.id).filter(
            Sentence.word_id == Word.id,
            Sentence.text.like("%___%"),
            Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
        ).exists()
        query = selector.db.query(Word, WordFrequency.rank).join(
            WordFrequency,
            and_(
                func.lower(Word.lemma) == func.lower(WordFrequency.word),
                WordFrequency.language_code == target_lang.code,
                WordFrequency.rank <= max_rank,
            ),
        ).filter(
            has_eligible_sentence,
        ).order_by(WordFrequency.rank.asc(), Word.id.asc())

        excluded_word_id = selector._get_excluded_word_id(exclude_card_id)
        recent_word_ids = selector._get_recent_correct_word_ids(user_id, days=7, limit=50)

        exclusions = {str(word_id) for word_id in recent_word_ids}
        if excluded_word_id:
            exclusions.add(str(excluded_word_id))

        ranked_candidates = query.limit(max(profile.ranked_candidate_pool * 3, 12)).all()
        word = choose_frequency_ordered_new_word(
            ranked_candidates,
            excluded_word_ids=exclusions,
            pool_size=profile.ranked_candidate_pool,
        )

        if word is None:
            fallback_candidates = query.limit(24).all()
            word = choose_frequency_ordered_new_word(
                fallback_candidates,
                excluded_word_ids={str(excluded_word_id)} if excluded_word_id else set(),
                pool_size=max(profile.ranked_candidate_pool, 4),
            )

        if word is None:
            return None
    else:
        has_eligible_sentence = selector.db.query(Sentence.id).filter(
            Sentence.word_id == Word.id,
            Sentence.text.like("%___%"),
            Sentence.quality_status.in_(DELIVERABLE_QUALITY_STATUS_VALUES),
        ).exists()
        query = selector.db.query(Word).join(
            WordFrequency,
            and_(
                func.lower(Word.lemma) == func.lower(WordFrequency.word),
                WordFrequency.language_code == target_lang.code,
                WordFrequency.rank <= max_rank,
            ),
        ).filter(
            has_eligible_sentence,
        )

        excluded_word_id = selector._get_excluded_word_id(exclude_card_id)
        recent_word_ids = selector._get_recent_correct_word_ids(user_id, days=7, limit=50)

        exclusions = set(recent_word_ids)
        if excluded_word_id:
            exclusions.add(excluded_word_id)

        words_without_recent = query.filter(~Word.id.in_(exclusions)).all()

        if len(words_without_recent) >= 10:
            word = random.choice(words_without_recent)
        else:
            if excluded_word_id:
                words_without_current = query.filter(Word.id != excluded_word_id).all()
                if words_without_current:
                    word = random.choice(words_without_current)
                else:
                    words = query.all()
                    if not words:
                        return None
                    word = random.choice(words)
            else:
                words = query.all()
                if not words:
                    return None
                word = random.choice(words)

    return build_selected_card(
        selector,
        user_id,
        word,
        is_new=True,
        selection_mode=selection_mode,
        exclude_card_id=exclude_card_id,
    )


def get_review_card(
    selector: 'CardSelectionService',
    user_id: str,
    review_candidates,
    selection_mode: Literal["spec4", "lingvist"],
    exclude_card_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Pick the best review candidate and return its payload."""
    if not review_candidates:
        return None

    review_words = [candidate[0] for candidate in review_candidates]
    word = selector.progression_service.pick_best_review_word(user_id, review_words)
    scheduler_state = next(
        (state for candidate_word, state in review_candidates if candidate_word.id == word.id),
        None,
    )
    return build_selected_card(
        selector,
        user_id,
        word,
        is_new=False,
        selection_mode=selection_mode,
        exclude_card_id=exclude_card_id,
        scheduler_card=scheduler_state.card if scheduler_state else None,
    )


def get_any_eligible_card(
    selector: 'CardSelectionService',
    user_id: str,
    progress: 'UserFrequencyProgress',
    selection_mode: Literal["spec4", "lingvist"],
    exclude_card_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Fallback to any eligible card to avoid empty seeded environments."""
    user, target_lang = selector._get_user_and_target_language(user_id)
    if not target_lang:
        return None

    max_rank = min(progress.current_window_end_rank, progress.word_goal_rank)
    card = _find_any_eligible_card_service(
        selector.db,
        target_language_id=user.target_language_id,
        target_language_code=target_lang.code,
        max_rank=max_rank,
        user_id=user_id,
        exclude_card_id=exclude_card_id,
    )
    if not card:
        return None

    word = card.sentence.word
    ucs = _get_card_review_state_service(
        selector.db,
        user_id=user_id,
        card_id=card.id,
    )
    is_new = ucs is None or ucs.status.value == 'NEW'
    return build_selected_card(
        selector,
        user_id,
        word,
        is_new=is_new,
        selection_mode=selection_mode,
        exclude_card_id=exclude_card_id,
        scheduler_card=card if ucs is not None else None,
    )


def get_due_relearn_card(
    selector: 'CardSelectionService',
    user_id: str,
    selection_mode: Literal["spec4", "lingvist"],
    exclude_card_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Return the highest-priority relearn card for Lingvist mode."""
    result = _get_due_relearn_candidate_service(
        selector.db,
        user_id=user_id,
        exclude_card_id=exclude_card_id,
    )
    if not result:
        return None

    scheduler_state, word = result
    return build_selected_card(
        selector,
        user_id,
        word,
        is_new=False,
        selection_mode=selection_mode,
        exclude_card_id=exclude_card_id,
        scheduler_card=scheduler_state.card,
    )
