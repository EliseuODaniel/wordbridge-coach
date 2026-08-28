"""User management endpoints for WordBridge Coach."""

import logging
from typing import Optional, List
from fastapi import APIRouter, HTTPException, Depends, status
from sqlalchemy.orm import Session
from pydantic import BaseModel
import uuid

from app.core.database import get_db
from app.core.time import utc_now
from app.models import (
    Card,
    ChatConversation,
    ChatLessonHistory,
    ChatMessage,
    Language,
    LearnerSkillState,
    MemoryStage,
    PedagogicalObservation,
    PlacementAssessment,
    ReviewEvent,
    Sentence,
    User,
    UserCardState,
    UserDailyStats,
    UserFrequencyProgress,
    UserLLMPreferences,
    UserLexicalState,
    UserSessionStats,
    UserThemeStats,
    UserWordStats,
    Word,
)
from app.services.course_capability_service import (
    VOCABULARY_GOAL_RANKS,
    get_course_language,
)

router = APIRouter()
logger = logging.getLogger(__name__)
ALLOWED_MODES = {"spec4", "lingvist"}


def _validate_profile_choices(*, word_goal_rank: int, mode: str) -> None:
    if word_goal_rank not in VOCABULARY_GOAL_RANKS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": "Invalid word_goal_rank",
                "message": f"word_goal_rank must be one of: {list(VOCABULARY_GOAL_RANKS)}",
            },
        )
    if mode not in ALLOWED_MODES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": "Invalid mode",
                "message": f"mode must be one of: {sorted(ALLOWED_MODES)}",
            },
        )


def _require_available_course(db: Session, language_code: str) -> Language:
    language, capability = get_course_language(db, language_code)
    if language is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": "Target language not configured",
                "message": f"Target language '{language_code}' is not configured",
            },
        )
    if capability is None or not capability.course_available:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error": "Course content unavailable",
                "message": f"Target language '{language_code}' does not have local deliverable course content yet",
            },
        )
    return language


class UserResponse(BaseModel):
    """Response model for user data"""
    id: str
    username: str
    language_preference: str
    target_language: str
    word_goal_rank: int
    mode: str
    created_at: str


def _serialize_user_response(user: User) -> dict:
    """Serialize a user model into the shared response payload."""
    target_language = (
        user.target_language_obj.code
        if user.target_language_obj and user.target_language_obj.code
        else "en"
    )

    return {
        "id": str(user.id),
        "username": user.username,
        "language_preference": user.language_preference,
        "target_language": target_language,
        "word_goal_rank": user.word_goal_rank,
        "mode": user.mode,
        "created_at": user.created_at.isoformat()
    }


class CreateUserRequest(BaseModel):
    """Request model for creating a user"""
    username: str
    language_preference: str = "pt"  # Native/interface language
    target_language: str = "en"    # Must have locally deliverable course content
    word_goal_rank: int = 100      # Frequency-rank target, not a proficiency claim
    mode: str = "spec4"           # Learning mode: "spec4" | "lingvist"


class UpdateUserRequest(BaseModel):
    """Request model for updating a user"""
    username: Optional[str] = None
    language_preference: Optional[str] = None  # Native/interface language
    target_language: Optional[str] = None     # Must have locally deliverable course content
    word_goal_rank: Optional[int] = None      # Frequency-rank target
    mode: Optional[str] = None                # Learning mode: "spec4" | "lingvist"


@router.get("/", response_model=List[UserResponse])
async def list_users(db: Session = Depends(get_db)):
    """
    List all users
    """
    try:
        users = db.query(User).all()
        return [_serialize_user_response(user) for user in users]
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": "Internal server error", "message": str(e)}
        )


@router.post("/", response_model=UserResponse)
async def create_user(
    user_data: CreateUserRequest,
    db: Session = Depends(get_db)
):
    """
    Create a new user
    """
    try:
        _validate_profile_choices(
            word_goal_rank=user_data.word_goal_rank,
            mode=user_data.mode,
        )
        # Check if username already exists
        existing_user = db.query(User).filter(User.username == user_data.username).first()
        if existing_user:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"error": "Username already taken", "message": f"Username '{user_data.username}' is already taken"}
            )

        target_lang = _require_available_course(db, user_data.target_language)

        # Get native language (interface language: pt, es, fr, en)
        native_lang = db.query(Language).filter(Language.code == user_data.language_preference).first()
        if not native_lang:
            native_lang = db.query(Language).filter(Language.code == "pt").first()
            if not native_lang:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail={"error": "Native language not found", "message": f"Native language '{user_data.language_preference}' not configured"}
                )

        # Create new user
        new_user = User(
            id=str(uuid.uuid4()),
            username=user_data.username,
            language_preference=user_data.language_preference,
            native_language_id=native_lang.id,
            target_language_id=target_lang.id,
            daily_new_limit=10,
            easiness_factor=2.5,
            word_goal_rank=user_data.word_goal_rank,  # ← Campo crítico adicionado!
            mode=user_data.mode  # ← Learning mode (spec4 | lingvist)
        )

        db.add(new_user)
        db.commit()
        db.refresh(new_user)

        # Initialize UserCardState for Band 1 cards for new users
        initialize_user_card_states(db, new_user.id, target_lang.id)

        db.refresh(new_user)
        logger.info(
            "user_profile_created user_id=%s target_language=%s mode=%s word_goal_rank=%s",
            str(new_user.id),
            target_lang.code,
            new_user.mode,
            new_user.word_goal_rank,
        )
        return _serialize_user_response(new_user)

    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        logger.exception("user_profile_create_failed username=%s", user_data.username)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": "Internal server error", "message": str(e)}
        )


def initialize_user_card_states(db: Session, user_id: str, target_language_id: str):
    """
    Initialize UserCardState for Band 1 cards for new users.
    This ensures new users have cards available immediately after account creation.
    """
    try:
        from sqlalchemy import and_

        # Get active cards from Band 1 (ranks 1-1000) for the target language
        band_1_cards = db.query(Card).join(Sentence).join(Word).filter(
            and_(
                Card.is_active == True,
                Sentence.language_id == target_language_id,
                Word.frequency_rank.isnot(None),
                Word.frequency_rank <= 1000  # Band 1
            )
        ).limit(50).all()  # Start with 50 cards to avoid overwhelming

        if not band_1_cards:
            print(f"Warning: No Band 1 cards found for language {target_language_id}")
            return

        # Create UserCardState for each card
        new_states = []
        for card in band_1_cards:
            # Check if UserCardState already exists
            existing_state = db.query(UserCardState).filter(
                and_(
                    UserCardState.user_id == user_id,
                    UserCardState.card_id == card.id
                )
            ).first()

            if not existing_state:
                new_state = UserCardState(
                    id=str(uuid.uuid4()),
                    user_id=user_id,
                    card_id=card.id,
                    status=MemoryStage.NEW,
                    easiness_factor=2.5,
                    interval_days=1,
                    repetitions=0,
                    next_review_at=utc_now()
                )
                new_states.append(new_state)

        if new_states:
            db.bulk_save_objects(new_states)
            db.commit()
            print(f"Initialized {len(new_states)} UserCardState records for new user {user_id}")

    except Exception as e:
        print(f"Error initializing UserCardState for user {user_id}: {e}")
        db.rollback()
        # Don't raise exception - user creation should still succeed
        pass


@router.get("/{user_id}", response_model=UserResponse)
async def get_user(
    user_id: str,
    db: Session = Depends(get_db)
):
    """
    Get user by ID
    """
    try:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error": "User not found", "message": f"User with ID {user_id} not found"}
            )

        return _serialize_user_response(user)

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": "Internal server error", "message": str(e)}
        )


@router.patch("/{user_id}", response_model=UserResponse)
async def update_user(
    user_id: str,
    user_data: UpdateUserRequest,
    db: Session = Depends(get_db)
):
    """
    Update a user
    """
    try:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error": "User not found", "message": f"User with ID {user_id} not found"}
            )

        # Track if target_language is being changed
        target_language_changed = False
        old_target_language_id = user.target_language_id

        # Update fields if provided
        if user_data.username is not None:
            # Check if username already exists (excluding current user)
            existing_user = db.query(User).filter(
                User.username == user_data.username,
                User.id != user_id
            ).first()
            if existing_user:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={"error": "Username already exists", "message": f"Username '{user_data.username}' is already taken"}
                )
            user.username = user_data.username

        if user_data.language_preference is not None:
            # Validate and set native language
            native_lang = db.query(Language).filter(Language.code == user_data.language_preference).first()
            if not native_lang:
                native_lang = db.query(Language).filter(Language.code == "pt").first()
                if not native_lang:
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail={"error": "Native language not found", "message": f"Native language '{user_data.language_preference}' not configured"}
                    )
            user.language_preference = user_data.language_preference
            user.native_language_id = native_lang.id

        if user_data.target_language is not None:
            target_lang = _require_available_course(db, user_data.target_language)

            # Check if target language is actually changing
            if user.target_language_id != target_lang.id:
                target_language_changed = True
                old_target_language_id = user.target_language_id
                user.target_language_id = target_lang.id

        # Spec4: Update word_goal_rank if provided
        if user_data.word_goal_rank is not None:
            # Validate against allowed values
            if user_data.word_goal_rank not in VOCABULARY_GOAL_RANKS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail={
                        "error": "Invalid word_goal_rank",
                        "message": f"word_goal_rank must be one of: {list(VOCABULARY_GOAL_RANKS)}"
                    }
                )

            # Update user goal
            user.word_goal_rank = user_data.word_goal_rank

            # Update UserFrequencyProgress if exists
            from app.models.user_frequency_progress import UserFrequencyProgress
            progress = db.query(UserFrequencyProgress).filter(
                UserFrequencyProgress.user_id == user_id
            ).first()

            if progress:
                # Clamp current_window_end_rank to new goal
                progress.word_goal_rank = user_data.word_goal_rank
                progress.current_window_end_rank = min(
                    progress.current_window_end_rank,
                    user_data.word_goal_rank
                )
                # Note: we DON'T clamp max_contiguous_mastered_rank as that represents actual progress
                logger.debug(
                    "Updated UserFrequencyProgress for user %s to goal %s",
                    user_id,
                    user_data.word_goal_rank
                )

        # Adaptive Scheduler: Update mode if provided
        if user_data.mode is not None:
            # Validate against allowed values
            if user_data.mode not in ALLOWED_MODES:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail={
                        "error": "Invalid mode",
                        "message": f"mode must be one of: {sorted(ALLOWED_MODES)}"
                    }
                )

            # Update user mode
            user.mode = user_data.mode
            logger.debug("Updated mode for user %s to %s", user_id, user_data.mode)

        db.commit()
        db.refresh(user)

        # If target language changed, reset user progress for new language
        if target_language_changed:
            print(f"Target language changed for user {user_id}, resetting progress for new language")
            # Remove existing UserCardState records for old language
            db.query(UserCardState).filter(UserCardState.user_id == user_id).delete()
            # Remove existing UserWordStats records for old language
            db.query(UserWordStats).filter(UserWordStats.user_id == user_id).delete()
            db.commit()
            # Initialize new cards for the new target language
            initialize_user_card_states(db, user_id, user.target_language_id)

        return _serialize_user_response(user)

    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": "Internal server error", "message": str(e)}
        )


@router.delete("/{user_id}")
async def delete_user(
    user_id: str,
    db: Session = Depends(get_db)
):
    """
    Delete a user and their associated data
    """
    try:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error": "User not found", "message": f"User with ID {user_id} not found"}
            )

        # Delete every direct and transitive learner-owned row explicitly. The
        # schema contains historical foreign keys without ON DELETE CASCADE, so
        # relying on a subset here makes profile cleanup fail as features grow.
        conversation_ids = db.query(ChatConversation.id).filter(
            ChatConversation.user_id == user_id,
        )
        deleted_chat_messages = db.query(ChatMessage).filter(
            ChatMessage.conversation_id.in_(conversation_ids),
        ).delete(synchronize_session=False)
        deleted_lesson_history = db.query(ChatLessonHistory).filter(
            ChatLessonHistory.conversation_id.in_(conversation_ids),
        ).delete(synchronize_session=False)
        deleted_conversations = db.query(ChatConversation).filter(
            ChatConversation.user_id == user_id,
        ).delete(synchronize_session=False)

        owned_models = (
            ("pedagogical_observations", PedagogicalObservation),
            ("placement_assessments", PlacementAssessment),
            ("learner_skill_states", LearnerSkillState),
            ("llm_preferences", UserLLMPreferences),
            ("lexical_states", UserLexicalState),
            ("frequency_progress", UserFrequencyProgress),
            ("daily_stats", UserDailyStats),
            ("session_stats", UserSessionStats),
            ("theme_stats", UserThemeStats),
            ("card_states", UserCardState),
            ("word_stats", UserWordStats),
            ("review_events", ReviewEvent),
        )
        deleted_records = {
            label: db.query(model).filter(model.user_id == user_id).delete(
                synchronize_session=False,
            )
            for label, model in owned_models
        }

        # Finally delete the user
        db.delete(user)
        db.commit()

        return {
            "message": "User deleted successfully",
            "deleted_records": {
                "user": 1,
                **deleted_records,
                "chat_messages": deleted_chat_messages,
                "chat_lesson_history": deleted_lesson_history,
                "chat_conversations": deleted_conversations,
            }
        }

    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"error": "Internal server error", "message": str(e)}
        )
