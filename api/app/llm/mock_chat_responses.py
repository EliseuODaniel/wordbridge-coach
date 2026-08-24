"""Conversational response helpers for the mock LLM provider."""

import asyncio
from typing import Any, AsyncGenerator, Dict, List

from app.llm.mock_text_analysis import _analyze_text


def _response_seed(text: str, analysis: dict, size: int) -> int:
    """Keep mock variety deterministic while considering recent conversation context."""
    context_signature = analysis.get("_context_signature", "")
    return sum(ord(char) for char in f"{text.lower()}|{context_signature}") % size


def _generate_greeting_response(text: str, analysis: dict) -> str:
    """Generate conversational response for greetings."""
    seed = _response_seed(text, analysis, 3)

    greetings = [
        "Hi! I'm doing well, thanks. I can explore a subject with you, explain its key ideas, and connect it to practical examples. What should we dive into?",
        "Hello! I'm ready to discuss a subject in depth, not just quiz you about it. I can start with the main idea and build useful context around it. What's on your mind today?",
        "Hey there! Bring me a topic and we'll unpack how it works, why it matters, and where it connects to everyday life. What would you like to explore?",
    ]

    return greetings[seed]


def _generate_meta_help_response(text: str, analysis: dict) -> str:
    """Generate helpful response for meta questions like 'what should I do'."""
    topic = analysis.get("topic", "general")

    # Generate practical suggestions based on topic
    suggestions = {
        "past_simple": [
            "A short personal story becomes clearer when it has a setting, a main event, and one memorable detail. Start with yesterday and add those three pieces. What happened first?",
            "A useful way to discuss the past is to build a small timeline: what happened first, what changed, and how it ended. This gives the conversation a real thread. What part of your last weekend would you like to describe?",
            "Travel stories are richer when they connect a place with a surprise, a person, or a decision. Choose one moment rather than listing the whole trip. Which moment stands out most?",
        ],
        "future": [
            "Plans become interesting when you explain both the goal and the reason behind it. You can also mention what might change the plan. What are you hoping to do tomorrow?",
            "A weekend plan usually has three useful angles: what you want to do, who is involved, and what you expect from it. That makes it easier to discuss than a bare schedule. What are you looking forward to most?",
            "Talking about a future goal is more meaningful when you connect it to one concrete next step. Even a small action can make the goal feel real. What would you like to begin soon?",
        ],
        "hobbies": [
            "Hobbies combine enjoyment with gradual skill-building. A good discussion can cover what first attracted you, what practice feels like, and what keeps you interested. Which hobby would you like to explore?",
            "A pastime often says something about how a person likes to learn, create, or recharge. Regular practice can also change the way the activity feels over time. What do you notice improving in your hobby?",
            "Activities done for fun can still involve deep knowledge, communities, and personal goals. Looking at one of those connections makes the topic much richer. What do you enjoy doing in your free time?",
        ],
        "work": [
            "Work is easier to discuss through the problems you solve, not only your job title. Daily decisions and trade-offs usually reveal the real shape of a role. What kind of problem do you solve most often?",
            "A role has both visible tasks and less visible skills such as judgment, communication, and prioritization. Those hidden skills often make the best conversation. Which part of your work requires the most judgment?",
            "A single workday can reveal routines, interruptions, and the choices that matter most. Focusing on one decision makes the story concrete. What was the most important decision in your last workday?",
        ],
        "general": [
            "We can take any subject and examine what it is, how it works, and why it matters. A concrete example will keep the discussion grounded. What subject are you curious about?",
            "A rich conversation usually starts with one real idea and then connects it to causes, consequences, and examples. I can contribute that context as we go. What would you like to understand better?",
            "We can explore a topic from several angles, including its history, its mechanism, and its practical impact. I'll explain first and keep any follow-up question to the end. Where should we begin?",
        ]
    }

    topic_suggestions = suggestions.get(topic, suggestions["general"])
    seed = _response_seed(text, analysis, len(topic_suggestions))
    return topic_suggestions[seed]


def _generate_question_response(text: str, analysis: dict) -> str:
    """Answer common factual topics or disclose the offline mock's limits honestly."""
    text_lower = text.lower()

    subject_answers = (
        (("black hole", "black holes"), "A black hole is a region where gravity bends spacetime so strongly that, beyond the event horizon, not even light can escape. It can form when a massive star collapses, while the bright material we see usually comes from a hot accretion disk outside the hole. The event horizon is a boundary, not a solid surface. Which part would you like to explore further?"),
        (("photosynthesis",), "Photosynthesis lets plants, algae, and some bacteria turn light energy into chemical energy. They use carbon dioxide and water to build sugars, releasing oxygen as a by-product. In plants, most of this process happens inside chloroplasts. Would you like to look more closely at the light reactions or the sugar-building stage?"),
        (("artificial intelligence", " ai "), "Artificial intelligence is a broad field that builds systems able to perform tasks associated with perception, prediction, language, or decision-making. Modern language models learn statistical patterns from large datasets and generate likely continuations; they do not understand or verify facts in the same way a person does. Their usefulness depends heavily on data, evaluation, and human oversight. Which aspect of AI interests you most?"),
        (("roman empire", "rome fall", "rome fell"), "The Roman Empire did not fall because of one event. In the West, political instability, civil wars, fiscal pressure, military dependence, migration, and invasions reinforced one another over centuries; the Eastern Empire continued for almost another thousand years. Historians therefore describe a long transformation as well as a collapse. Which cause would you like to examine more closely?"),
    )
    padded_text = f" {text_lower} "
    for keywords, answer in subject_answers:
        if any(keyword in padded_text for keyword in keywords):
            return answer

    return (
        "This lightweight offline mode has limited subject knowledge, so I should not invent a factual answer. "
        "The full Muse provider can explain the core idea, add context and examples, and then narrow the discussion. "
        "Which aspect of the subject matters most to you?"
    )


def _generate_command_response(text: str, analysis: dict) -> str:
    """Generate response for short commands like 'let's go'."""
    text_lower = text.lower()

    if "let's go" in text_lower or "lets go" in text_lower:
        return "Let's begin with one clear idea and build its context, examples, and implications together. What subject should we explore?"
    elif "ok" in text_lower or "okay" in text_lower:
        return "All right. I'll keep contributing useful explanations and leave any follow-up question until the end. What should we examine next?"
    elif "yes" in text_lower:
        return "That gives us a clear direction. We can now take the central idea one step deeper and connect it to a concrete example. Which part should we develop?"
    elif "no" in text_lower:
        return "That's useful because it rules out one direction without ending the discussion. We can change the angle or move to a new subject. What would fit better?"
    else:
        contextual_follow_ups = {
            "hobbies": "A hobby becomes more rewarding as practice reveals details that beginners cannot yet notice. That gradual change is part of the enjoyment. What do you enjoy most about it?",
            "work": "The most interesting part of work is often the judgment behind a task: the constraints, trade-offs, and people involved. Which part deserves a closer look?",
            "past_simple": "A past event becomes a story when its cause, turning point, and consequence are connected. One vivid detail can make that structure memorable. What happened next?",
            "future": "A future plan is easier to act on when the next step and the main uncertainty are both visible. That turns an intention into a decision. What will you do next?",
        }
        topic = analysis.get("topic", "general")
        if topic in contextual_follow_ups:
            return contextual_follow_ups[topic]

        seed = _response_seed(text_lower, analysis, 3)
        responses = [
            "I understand. I'll add substance and examples as the conversation develops instead of returning every turn as a question. What should we explore next?",
            "All right. We can deepen the current idea by looking at how it works, why it matters, and where the simple explanation breaks down. Which angle interests you?",
            "I'm ready. Bring in a subject and I'll help build the explanation, context, and practical connections before asking for your view. What's on your mind?",
        ]
        return responses[seed]


def _generate_statement_response(text: str, analysis: dict) -> str:
    """Generate conversational response for statements."""
    topic = analysis.get("topic", "general")

    responses_by_topic = {
        "past_simple": [
            "Past experiences become vivid when a story includes a setting, a turning point, and one sensory detail. Those details help another person understand why the moment mattered. What happened next?",
            "One event can be understood through its cause, the experience itself, and what changed afterward. That structure often reveals more than a list of actions. What was the most important part for you?",
            "A personal memory carries both facts and interpretation: what happened and what it meant to you. The contrast between expectation and reality is often especially interesting. What surprised you most?",
        ],
        "future": [
            "A plan becomes stronger when it connects a goal to a concrete next step and a likely obstacle. Thinking about both makes the future less abstract. What is the first step?",
            "Anticipation is part of why future plans motivate us: the mind rehearses possible rewards before they happen. A realistic plan also leaves room for uncertainty. What are you looking forward to most?",
            "Future choices often involve a trade-off between what is urgent and what is meaningful. Naming that trade-off can make the plan clearer. What matters most in this decision?",
        ],
        "hobbies": [
            "A hobby can provide both recovery and deliberate practice. As skill grows, people often notice finer details and find new kinds of enjoyment in the same activity. What part keeps you engaged?",
            "Hobbies create a useful loop: curiosity leads to practice, practice reveals complexity, and that complexity renews curiosity. Communities around an activity can deepen that loop too. What have you learned recently?",
            "Enjoyment and challenge do not have to be opposites. The best hobbies often alternate easy flow with a difficulty just beyond the current skill level. Which part feels challenging now?",
        ],
        "work": [
            "Work is shaped not only by tasks but also by decisions, constraints, and the people affected by the result. The most valuable expertise often appears when priorities conflict. Which trade-off appears most often in your role?",
            "A challenging role can build judgment when feedback arrives quickly enough to learn from decisions. Clear boundaries also matter, because constant pressure without recovery reduces performance. What kind of challenge are you facing?",
            "The visible output of a job usually rests on hidden coordination, domain knowledge, and repeated small choices. Examining one of those choices can reveal the real expertise involved. Which decision deserves a closer look?",
        ],
        "general": [
            "That idea can be explored through its mechanism, its context, and its consequences. A concrete example often shows where the simple explanation stops being enough. Which angle should we examine first?",
            "There is usually a useful distinction between what something appears to do and how it actually works. Looking at causes and trade-offs makes the discussion more precise. What part would you like to unpack?",
            "A strong discussion connects the central idea to evidence, examples, and practical implications. I can help build those connections instead of leaving all the explanation to you. Which connection interests you most?",
        ]
    }

    topic_responses = responses_by_topic.get(topic, responses_by_topic["general"])
    seed = _response_seed(text, analysis, len(topic_responses))
    return topic_responses[seed]


async def chat_stream(
    messages: List[Dict[str, str]],
    system_prompt: str,
    generation_config: Dict[str, Any]
) -> AsyncGenerator[str, None]:
    """
    Mock streaming chat completion with conversational, context-aware responses.

    Routes responses by intent (greeting, question, command, statement)
    to provide natural, conversation-first replies.
    """
    # Extract last user message
    user_messages = [m for m in messages if m.get("role") == "user"]
    if not user_messages:
        # Fallback for empty conversation
        last_user_content = "Hello"
    else:
        last_user_content = user_messages[-1].get("content", "Hello")

    # Get lesson frame from config (if available)
    lesson_frame = generation_config.get("lesson_frame", {})

    # Use unified text analysis
    analysis = _analyze_text(last_user_content, lesson_frame)
    previous_messages = messages[:-1][-6:]
    analysis["_context_signature"] = "|".join(
        [system_prompt, *(f"{message.get('role', '')}:{message.get('content', '')}" for message in previous_messages)]
    )
    if len(user_messages) > 1 and analysis.get("topic", "general") == "general":
        previous_user_content = user_messages[-2].get("content", "")
        previous_topic = _analyze_text(previous_user_content, lesson_frame).get("topic", "general")
        if previous_topic != "general":
            analysis["topic"] = previous_topic
    intent = analysis.get("intent", "statement")

    # Route by intent to generate appropriate response
    if intent == "greeting":
        response = _generate_greeting_response(last_user_content, analysis)

    elif intent == "question":
        # Check if it's a meta-help question
        text_lower = last_user_content.lower()
        meta_keywords = ["what should", "how can", "help me", "what do", "tell me"]
        is_meta_help = any(kw in text_lower for kw in meta_keywords)

        if is_meta_help:
            response = _generate_meta_help_response(last_user_content, analysis)
        else:
            response = _generate_question_response(last_user_content, analysis)

    elif intent == "short":
        response = _generate_command_response(last_user_content, analysis)

    else:  # statement
        response = _generate_statement_response(last_user_content, analysis)

    # Add appropriate punctuation at the end (single punctuation)
    if not response.endswith((".", "?", "!")):
        # Determine if it's a question or statement
        if "?" in response or response.endswith("?"):
            response = response + "?"
        else:
            response = response + "."

    # Split into tokens and stream
    tokens = response.split()

    # Stream tokens with small delay to simulate real LLM
    for token in tokens:
        await asyncio.sleep(0.05)  # 50ms per token (simulates generation time)
        yield token + " "
