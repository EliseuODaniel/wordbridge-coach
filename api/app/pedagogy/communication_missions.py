"""Small, versioned communicative mission catalog for guided chat practice."""

from __future__ import annotations

from dataclasses import asdict, dataclass


MISSION_CATALOG_VERSION = "communication-missions-v1"


@dataclass(frozen=True)
class CommunicationMission:
    id: str
    title: str
    scenario: str
    learner_role: str
    coach_role: str
    mission_type: str
    cefr_level: str
    target_skill_code: str
    can_do: str
    learning_goal: str
    expected_intent: str
    success_criteria: tuple[str, ...]
    opening: str

    def as_payload(self) -> dict:
        return {**asdict(self), "success_criteria": list(self.success_criteria)}


MISSIONS = (
    CommunicationMission(
        id="order-cafe-a1",
        title="Pedir em um café",
        scenario="Você está em um café e quer pedir uma bebida e algo para comer.",
        learner_role="cliente",
        coach_role="atendente do café",
        mission_type="interaction",
        cefr_level="A1",
        target_skill_code="en.interaction.questions",
        can_do="Fazer um pedido simples e responder a uma pergunta de confirmação.",
        learning_goal="make a clear café order and confirm one detail",
        expected_intent="order_food_and_drink",
        success_criteria=("pedir dois itens", "usar uma forma cortês", "confirmar ou corrigir um detalhe"),
        opening="Hi! What can I get for you today?",
    ),
    CommunicationMission(
        id="change-appointment-a2",
        title="Remarcar um compromisso",
        scenario="Você precisa explicar que não poderá ir e combinar um novo horário.",
        learner_role="pessoa que precisa remarcar",
        coach_role="recepcionista",
        mission_type="interaction",
        cefr_level="A2",
        target_skill_code="en.interaction.topic_exchange",
        can_do="Explicar brevemente um problema e negociar uma alternativa.",
        learning_goal="reschedule an appointment with a reason and an alternative",
        expected_intent="reschedule_appointment",
        success_criteria=("explicar o motivo brevemente", "propor outro horário", "confirmar o acordo final"),
        opening="Hello, this is Green Street Clinic. How can I help?",
    ),
    CommunicationMission(
        id="relay-message-a2",
        title="Repassar uma mensagem",
        scenario="Um colega não entendeu um aviso. Explique em palavras simples o ponto principal e o que ele deve fazer.",
        learner_role="colega que entendeu o aviso",
        coach_role="colega que pede ajuda",
        mission_type="mediation",
        cefr_level="A2",
        target_skill_code="en.mediation.relay_main_point",
        can_do="Repassar o sentido principal de uma mensagem curta com linguagem simples.",
        learning_goal="relay the main point and next action from a short notice",
        expected_intent="mediate_short_message",
        success_criteria=("dizer o ponto principal", "explicar a ação necessária", "checar se a outra pessoa entendeu"),
        opening="I missed the notice about tomorrow's meeting. What do I need to know?",
    ),
    CommunicationMission(
        id="compare-options-b1",
        title="Comparar duas opções",
        scenario="Vocês estão escolhendo entre viajar de trem ou de ônibus para um fim de semana.",
        learner_role="pessoa que recomenda uma opção",
        coach_role="amigo que apresenta contrapontos",
        mission_type="interaction",
        cefr_level="B1",
        target_skill_code="en.interaction.topic_exchange",
        can_do="Comparar opções, justificar uma preferência e responder a um contraponto.",
        learning_goal="compare travel options and defend a practical recommendation",
        expected_intent="compare_and_recommend",
        success_criteria=("comparar custo e tempo", "justificar a preferência", "responder a um contraponto"),
        opening="Should we take the train or the bus for our weekend trip?",
    ),
)

_MISSION_BY_ID = {mission.id: mission for mission in MISSIONS}


def get_communication_mission(mission_id: str) -> CommunicationMission | None:
    return _MISSION_BY_ID.get(mission_id)


def list_communication_missions() -> list[dict]:
    return [mission.as_payload() for mission in MISSIONS]
