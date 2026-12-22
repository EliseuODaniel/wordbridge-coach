//! PT-BR → EN L1 Contrastive Interference Engine.
//!
//! Houses a curated 32-item contrastive catalog across 5 categories
//! (`false_cognate`, `collocation`, `preposition`, `syntax_transfer`, `phonology`),
//! deterministic answer-level interference detection, Roleplay utterance error harvesting,
//! and interactive contrastive drills.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Category of PT-BR → EN L1 transfer interference.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContrastiveCategory {
    FalseCognate,
    Collocation,
    Preposition,
    SyntaxTransfer,
    Phonology,
}

/// Detected PT-BR → EN interference hit with concise PT-BR coaching.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct L1InterferenceHit {
    pub id: String,
    pub category: ContrastiveCategory,
    pub pt_br_pattern: String,
    pub wrong_example: String,
    pub natural_en: String,
    pub explanation_pt: String,
    pub tip_pt: String,
}

/// Error harvested from free-form Roleplay or writing output.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HarvestableError {
    pub hit: L1InterferenceHit,
    pub matched_fragment: String,
    pub suggested_correction: String,
}

/// Interactive contrastive drill targeting a specific PT-BR → EN trap.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContrastiveDrill {
    pub id: String,
    pub category: ContrastiveCategory,
    pub title_pt: String,
    pub pt_br_trap: String,
    pub prompt_en: String,
    pub wrong_sentence: String,
    pub correct_sentence: String,
    pub options: Vec<String>,
    pub answer: String,
    pub explanation_pt: String,
    pub tip_pt: String,
}

struct ContrastiveEntry {
    id: &'static str,
    category: ContrastiveCategory,
    title_pt: &'static str,
    pt_br_pattern: &'static str,
    wrong_example: &'static str,
    natural_en: &'static str,
    explanation_pt: &'static str,
    tip_pt: &'static str,
    prompt_en: &'static str,
    options: [&'static str; 4],
    answer: &'static str,
    /// `(trap_token, expected_token)` pairs for answer-vs-expected detection.
    confusion_pairs: &'static [(&'static str, &'static str)],
    /// Substring patterns in learner utterances that signal this L1 trap.
    utterance_patterns: &'static [&'static str],
    suggested_correction: &'static str,
}

const CATALOG: [ContrastiveEntry; 32] = [
    // ================= 1. FALSE COGNATES (8) =================
    ContrastiveEntry {
        id: "l1-fc-actually-currently",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Actually vs Currently",
        pt_br_pattern: "Usar 'actually' no sentido de 'atualmente'",
        wrong_example: "Actually, I work as a software engineer.",
        natural_en: "Currently, I work as a software engineer.",
        explanation_pt: "'Actually' significa 'na verdade'; para 'atualmente', use 'currently' ou 'nowadays'.",
        tip_pt: "Troque mentalmente: actually = na verdade; currently = atualmente.",
        prompt_en: "She is ___ living in Toronto, though she grew up in Recife.",
        options: ["currently", "actually", "eventually", "present"],
        answer: "currently",
        confusion_pairs: &[("actually", "currently"), ("actually", "nowadays")],
        utterance_patterns: &["actually i work", "actually i live", "actually we are working"],
        suggested_correction: "Use 'currently' instead of 'actually' for 'atualmente'.",
    },
    ContrastiveEntry {
        id: "l1-fc-pretend-intend",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Pretend vs Intend",
        pt_br_pattern: "Usar 'pretend' no sentido de 'pretender'",
        wrong_example: "I pretend to travel to Canada next year.",
        natural_en: "I intend to travel to Canada next year.",
        explanation_pt: "'Pretend' significa 'fingir'; para 'pretender / planejar', use 'intend' ou 'plan'.",
        tip_pt: "Pretend = fingir; Intend = ter intenção.",
        prompt_en: "We ___ to launch the new feature before the end of the quarter.",
        options: ["intend", "pretend", "attend", "extend"],
        answer: "intend",
        confusion_pairs: &[("pretend", "intend"), ("pretend", "plan")],
        utterance_patterns: &["i pretend to travel", "i pretend to study", "i pretend to work", "we pretend to launch"],
        suggested_correction: "Use 'intend to' or 'plan to' instead of 'pretend to'.",
    },
    ContrastiveEntry {
        id: "l1-fc-push-pull",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Push vs Pull",
        pt_br_pattern: "Confundir 'push' com 'puxar'",
        wrong_example: "Push the door toward you to open it.",
        natural_en: "Pull the door toward you to open it.",
        explanation_pt: "'Push' significa empurrar; 'pull' significa puxar.",
        tip_pt: "Push = empurrar (para longe); Pull = puxar (para perto).",
        prompt_en: "The sign says '___', so bring the door toward yourself.",
        options: ["Pull", "Push", "Press", "Pass"],
        answer: "Pull",
        confusion_pairs: &[("push", "pull"), ("pull", "push")],
        utterance_patterns: &["push toward", "push the door toward"],
        suggested_correction: "Use 'pull' for puxar and 'push' for empurrar.",
    },
    ContrastiveEntry {
        id: "l1-fc-parents-relatives",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Parents vs Relatives",
        pt_br_pattern: "Usar 'parents' para falar de 'parentes' em geral",
        wrong_example: "All my parents—uncles, aunts, and cousins—came to dinner.",
        natural_en: "All my relatives—uncles, aunts, and cousins—came to dinner.",
        explanation_pt: "'Parents' significa apenas pai e mãe; 'relatives' significa parentes.",
        tip_pt: "Parents = pais; Relatives = parentes (tios, primos, avós).",
        prompt_en: "Several ___ from my mother's side visited us during the holidays.",
        options: ["relatives", "parents", "partners", "neighbors"],
        answer: "relatives",
        confusion_pairs: &[("parents", "relatives")],
        utterance_patterns: &["all my parents", "many parents in my family"],
        suggested_correction: "Use 'relatives' for parentes (uncles, aunts, cousins).",
    },
    ContrastiveEntry {
        id: "l1-fc-attend-assist",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Attend vs Assist",
        pt_br_pattern: "Usar 'assist' no sentido de 'assistir/participar de uma aula ou reunião'",
        wrong_example: "I will assist the conference tomorrow.",
        natural_en: "I will attend the conference tomorrow.",
        explanation_pt: "'Assist' significa ajudar; 'attend' significa comparecer/participar (e 'watch' para assistir tela/TV).",
        tip_pt: "Attend = comparecer; Watch = assistir TV/filme; Assist = ajudar.",
        prompt_en: "Over 200 developers will ___ the workshop on Friday.",
        options: ["attend", "assist", "watch", "pretend"],
        answer: "attend",
        confusion_pairs: &[("assist", "attend"), ("assist", "watch")],
        utterance_patterns: &["assist the class", "assist the meeting", "assist the conference", "assist a movie"],
        suggested_correction: "Use 'attend' for meetings/classes or 'watch' for movies/TV.",
    },
    ContrastiveEntry {
        id: "l1-fc-library-bookstore",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Library vs Bookstore",
        pt_br_pattern: "Usar 'library' para 'livraria'",
        wrong_example: "I bought this novel at the library downtown.",
        natural_en: "I bought this novel at the bookstore downtown.",
        explanation_pt: "'Library' é biblioteca (empréstimo); 'bookstore' (ou 'bookshop') é livraria (venda).",
        tip_pt: "Library = biblioteca; Bookstore = livraria.",
        prompt_en: "I want to buy a new dictionary at the ___ on Main Street.",
        options: ["bookstore", "library", "notebook", "office"],
        answer: "bookstore",
        confusion_pairs: &[("library", "bookstore"), ("library", "bookshop")],
        utterance_patterns: &["bought at the library", "buy a book at the library"],
        suggested_correction: "Use 'bookstore' when buying books; 'library' is for borrowing.",
    },
    ContrastiveEntry {
        id: "l1-fc-realize-achieve",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Realize vs Achieve",
        pt_br_pattern: "Usar 'realize' como 'realizar um evento/tarefa'",
        wrong_example: "We realized a meeting with the client yesterday.",
        natural_en: "We held a meeting with the client yesterday.",
        explanation_pt: "'Realize' significa perceber/dar-se conta; para realizar metas ou eventos use 'achieve', 'carry out' ou 'hold'.",
        tip_pt: "Realize = perceber; Achieve = alcançar; Hold = realizar evento/reunião.",
        prompt_en: "It took years of practice to ___ her goal of fluency.",
        options: ["achieve", "realize", "attend", "notice"],
        answer: "achieve",
        confusion_pairs: &[("realize", "achieve"), ("realized", "held"), ("realize", "carry out")],
        utterance_patterns: &["realized a meeting", "realize a meeting", "realize a party"],
        suggested_correction: "Use 'hold a meeting' or 'achieve a goal' instead of 'realize'.",
    },
    ContrastiveEntry {
        id: "l1-fc-resume-summary",
        category: ContrastiveCategory::FalseCognate,
        title_pt: "Resume vs Summary",
        pt_br_pattern: "Usar 'resume' no sentido de 'resumo'",
        wrong_example: "Can you write a short resume of the article?",
        natural_en: "Can you write a short summary of the article?",
        explanation_pt: "'Résumé' significa currículo (e o verbo 'resume' significa retomar); 'resumo' é 'summary'.",
        tip_pt: "Summary = resumo; Résumé = currículo; Resume (verbo) = retomar.",
        prompt_en: "Please share a two-paragraph ___ of the meeting notes.",
        options: ["summary", "resume", "curriculum", "abstracted"],
        answer: "summary",
        confusion_pairs: &[("resume", "summary")],
        utterance_patterns: &["resume of the article", "resume of the book", "resume of the meeting"],
        suggested_correction: "Use 'summary' for resumo; 'résumé' means CV.",
    },
    // ================= 2. COLLOCATIONS (6) =================
    ContrastiveEntry {
        id: "l1-col-make-do",
        category: ContrastiveCategory::Collocation,
        title_pt: "Make vs Do",
        pt_br_pattern: "Trocar 'make' e 'do' (ambos traduzidos como 'fazer')",
        wrong_example: "I need to make my homework before I do a decision.",
        natural_en: "I need to do my homework before I make a decision.",
        explanation_pt: "'Do' acompanha tarefas/rotinas ('do homework', 'do work'); 'make' acompanha criação/escolhas ('make a decision', 'make a mistake').",
        tip_pt: "Do = tarefa/ação (homework, business); Make = criar/decidir (decision, mistake, coffee).",
        prompt_en: "Don't be afraid to ___ a mistake when practicing speaking.",
        options: ["make", "do", "take", "give"],
        answer: "make",
        confusion_pairs: &[("do", "make"), ("make", "do")],
        utterance_patterns: &["make homework", "make my homework", "do a mistake", "do a decision", "did a mistake"],
        suggested_correction: "Use 'do homework' and 'make a mistake / make a decision'.",
    },
    ContrastiveEntry {
        id: "l1-col-say-tell",
        category: ContrastiveCategory::Collocation,
        title_pt: "Say vs Tell",
        pt_br_pattern: "Usar 'say me' em vez de 'tell me'",
        wrong_example: "She said me that the train was delayed.",
        natural_en: "She told me that the train was delayed.",
        explanation_pt: "'Tell' pede diretamente a pessoa ('tell me'); 'say' foca nas palavras ou usa 'to' ('say to me').",
        tip_pt: "Tell + pessoa (tell me); Say + mensagem (say that...).",
        prompt_en: "Could you ___ me where the nearest pharmacy is?",
        options: ["tell", "say", "speak", "talk"],
        answer: "tell",
        confusion_pairs: &[("say", "tell"), ("said", "told")],
        utterance_patterns: &["say me", "said me", "says me"],
        suggested_correction: "Use 'tell me / told me' instead of 'say me / said me'.",
    },
    ContrastiveEntry {
        id: "l1-col-miss-lose",
        category: ContrastiveCategory::Collocation,
        title_pt: "Miss vs Lose",
        pt_br_pattern: "Usar 'lose' para transporte ou compromissos ('perder o ônibus')",
        wrong_example: "I woke up late and lost the bus.",
        natural_en: "I woke up late and missed the bus.",
        explanation_pt: "'Miss' é usado para transporte, aulas, reuniões e oportunidades; 'lose' é para objetos, dinheiro ou jogos.",
        tip_pt: "Miss = transporte/evento/saudade; Lose = objeto/jogo.",
        prompt_en: "Leave ten minutes early so you don't ___ your flight.",
        options: ["miss", "lose", "drop", "skip"],
        answer: "miss",
        confusion_pairs: &[("lose", "miss"), ("lost", "missed")],
        utterance_patterns: &["lost the bus", "lose the bus", "lost the train", "lost my flight", "lose the flight"],
        suggested_correction: "Use 'miss the bus / flight' instead of 'lose'.",
    },
    ContrastiveEntry {
        id: "l1-col-borrow-lend",
        category: ContrastiveCategory::Collocation,
        title_pt: "Borrow vs Lend",
        pt_br_pattern: "Confundir 'borrow' e 'lend' (ambos = 'emprestar')",
        wrong_example: "Can you borrow me your pen?",
        natural_en: "Can you lend me your pen?",
        explanation_pt: "'Lend' é dar emprestado ('lend me'); 'borrow' é pegar emprestado ('borrow from you').",
        tip_pt: "Lend = dar emprestado; Borrow = pegar emprestado.",
        prompt_en: "May I ___ your umbrella? I'll return it tomorrow.",
        options: ["borrow", "lend", "loan", "give"],
        answer: "borrow",
        confusion_pairs: &[("borrow", "lend"), ("lend", "borrow")],
        utterance_patterns: &["borrow me", "borrowed me"],
        suggested_correction: "Use 'lend me' (dar emprestado) or 'borrow from' (pegar emprestado).",
    },
    ContrastiveEntry {
        id: "l1-col-remember-remind",
        category: ContrastiveCategory::Collocation,
        title_pt: "Remember vs Remind",
        pt_br_pattern: "Usar 'remember me' para 'me lembre'",
        wrong_example: "Remember me to call the dentist later.",
        natural_en: "Remind me to call the dentist later.",
        explanation_pt: "'Remind' significa fazer alguém lembrar; 'remember' significa lembrar por si mesmo.",
        tip_pt: "Remind someone = lembrar alguém; Remember = lembrar sozinho.",
        prompt_en: "That song always ___ me of our trip to Florianópolis.",
        options: ["reminds", "remembers", "recalls", "thinks"],
        answer: "reminds",
        confusion_pairs: &[("remember", "remind"), ("remembers", "reminds")],
        utterance_patterns: &["remember me to", "remember me of"],
        suggested_correction: "Use 'remind me' instead of 'remember me'.",
    },
    ContrastiveEntry {
        id: "l1-col-be-age-states",
        category: ContrastiveCategory::Collocation,
        title_pt: "Be vs Have (idade e sensações)",
        pt_br_pattern: "Usar 'have' para idade, fome, sede ou medo",
        wrong_example: "I have 28 years and I have hungry.",
        natural_en: "I am 28 years old and I am hungry.",
        explanation_pt: "Em inglês, idade, fome, sede, frio e sono usam o verbo 'to be', nunca 'have'.",
        tip_pt: "I am 28 / I am hungry / I am thirsty / I am cold.",
        prompt_en: "My sister ___ 30 years old and lives in Curitiba.",
        options: ["is", "has", "have", "are"],
        answer: "is",
        confusion_pairs: &[("have", "am"), ("has", "is")],
        utterance_patterns: &["i have 1", "i have 2", "i have 3", "i have 4", "i have 5", "years old", "have hungry", "have thirsty"],
        suggested_correction: "Use 'to be' for age and physical states (e.g., 'I am 28 years old', 'I am hungry').",
    },
    // ================= 3. PREPOSITIONS (6) =================
    ContrastiveEntry {
        id: "l1-prep-in-on-at",
        category: ContrastiveCategory::Preposition,
        title_pt: "In / On / At (tempo e lugar)",
        pt_br_pattern: "Usar 'in' para tudo onde o português usa 'em/no/na'",
        wrong_example: "The call starts in 9 a.m. in Monday.",
        natural_en: "The call starts at 9 a.m. on Monday.",
        explanation_pt: "Use 'at' para horários exatos, 'on' para dias/datas e 'in' para meses, anos e períodos maiores.",
        tip_pt: "Pirâmide: IN (ano/mês) > ON (dia/data) > AT (hora exata).",
        prompt_en: "Let's meet ___ 3:30 p.m. ___ Thursday.",
        options: ["at / on", "in / in", "on / at", "at / in"],
        answer: "at / on",
        confusion_pairs: &[("in", "on"), ("in", "at")],
        utterance_patterns: &["in monday", "in tuesday", "in wednesday", "in thursday", "in friday", "in saturday", "in sunday"],
        suggested_correction: "Use 'on' for days of the week and 'at' for exact clock times.",
    },
    ContrastiveEntry {
        id: "l1-prep-depend-on",
        category: ContrastiveCategory::Preposition,
        title_pt: "Depend on (não 'depend of')",
        pt_br_pattern: "Traduzir 'depender de' como 'depend of'",
        wrong_example: "It depends of the weather.",
        natural_en: "It depends on the weather.",
        explanation_pt: "Em inglês, o verbo 'depend' exige sempre a preposição 'on' (ou 'upon').",
        tip_pt: "Sempre em bloco: depend on.",
        prompt_en: "Success in spaced repetition depends ___ daily consistency.",
        options: ["on", "of", "from", "to"],
        answer: "on",
        confusion_pairs: &[("of", "on")],
        utterance_patterns: &["depend of", "depends of", "depending of", "depended of"],
        suggested_correction: "Use 'depend on' instead of 'depend of'.",
    },
    ContrastiveEntry {
        id: "l1-prep-married-to",
        category: ContrastiveCategory::Preposition,
        title_pt: "Married to (não 'married with')",
        pt_br_pattern: "Traduzir 'casado com' como 'married with'",
        wrong_example: "He is married with a doctor.",
        natural_en: "He is married to a doctor.",
        explanation_pt: "Em inglês, 'married' combina com 'to' para indicar o cônjuge.",
        tip_pt: "Sempre: married to someone.",
        prompt_en: "She has been married ___ her partner for five years.",
        options: ["to", "with", "for", "at"],
        answer: "to",
        confusion_pairs: &[("with", "to")],
        utterance_patterns: &["married with"],
        suggested_correction: "Use 'married to' instead of 'married with'.",
    },
    ContrastiveEntry {
        id: "l1-prep-listen-to",
        category: ContrastiveCategory::Preposition,
        title_pt: "Listen to (não omitir 'to')",
        pt_br_pattern: "Omitir 'to' após 'listen' ('listen music')",
        wrong_example: "I listen music while I study.",
        natural_en: "I listen to music while I study.",
        explanation_pt: "Quando há um objeto após 'listen', a preposição 'to' é obrigatória.",
        tip_pt: "Listen + to + objeto (listen to music, listen to me).",
        prompt_en: "Do you like to listen ___ audiobooks on the train?",
        options: ["to", "at", "for", "no preposition"],
        answer: "to",
        confusion_pairs: &[("listen", "listen to")],
        utterance_patterns: &["listen music", "listening music", "listened music", "listen podcasts", "listen the"],
        suggested_correction: "Add 'to' after 'listen' before an object (e.g., 'listen to music').",
    },
    ContrastiveEntry {
        id: "l1-prep-wait-for",
        category: ContrastiveCategory::Preposition,
        title_pt: "Wait for (não omitir 'for')",
        pt_br_pattern: "Omitir 'for' após 'wait' ('wait you')",
        wrong_example: "I am waiting you at the entrance.",
        natural_en: "I am waiting for you at the entrance.",
        explanation_pt: "Em inglês, 'wait' exige 'for' antes da pessoa ou coisa esperada.",
        tip_pt: "Wait + for + pessoa/coisa (wait for the bus, wait for me).",
        prompt_en: "We are waiting ___ the confirmation email.",
        options: ["for", "to", "at", "no preposition"],
        answer: "for",
        confusion_pairs: &[("wait", "wait for")],
        utterance_patterns: &["waiting you", "wait you", "waiting the bus", "wait the bus"],
        suggested_correction: "Use 'wait for' before the person or thing you are waiting on.",
    },
    ContrastiveEntry {
        id: "l1-prep-arrive-in-at",
        category: ContrastiveCategory::Preposition,
        title_pt: "Arrive in / at (não 'arrive to')",
        pt_br_pattern: "Traduzir 'chegar em/a' como 'arrive to'",
        wrong_example: "We arrived to the airport at 6 a.m.",
        natural_en: "We arrived at the airport at 6 a.m.",
        explanation_pt: "Use 'arrive at' para locais específicos (aeroporto, hotel) e 'arrive in' para cidades/países. Nunca 'arrive to'.",
        tip_pt: "Arrive at (ponto específico) / Arrive in (cidade/país).",
        prompt_en: "Our flight arrives ___ São Paulo early tomorrow morning.",
        options: ["in", "to", "on", "into"],
        answer: "in",
        confusion_pairs: &[("to", "at"), ("to", "in")],
        utterance_patterns: &["arrive to", "arrived to", "arriving to"],
        suggested_correction: "Use 'arrive at' (specific place) or 'arrive in' (city/country), never 'arrive to'.",
    },
    // ================= 4. SYNTAX TRANSFER (6) =================
    ContrastiveEntry {
        id: "l1-syn-there-is-vs-have",
        category: ContrastiveCategory::SyntaxTransfer,
        title_pt: "There is/are vs Have",
        pt_br_pattern: "Usar 'have' no sentido existencial ('tem muita gente')",
        wrong_example: "Have many people in the café today.",
        natural_en: "There are many people in the café today.",
        explanation_pt: "Para expressar existência ('há/tem'), o inglês usa 'there is' (singular) ou 'there are' (plural).",
        tip_pt: "Existência = There is / There are; Posse = I have.",
        prompt_en: "___ three open pull requests waiting for review.",
        options: ["There are", "Have", "There is", "It has"],
        answer: "There are",
        confusion_pairs: &[("have", "there is"), ("have", "there are")],
        utterance_patterns: &["have many people", "have a lot of people", "have two options", "has a problem here"],
        suggested_correction: "Use 'There is / There are' instead of existential 'have'.",
    },
    ContrastiveEntry {
        id: "l1-syn-dummy-it",
        category: ContrastiveCategory::SyntaxTransfer,
        title_pt: "Sujeito obrigatório ('It is raining')",
        pt_br_pattern: "Omitir o sujeito em frases impessoais ('Is raining', 'Is important')",
        wrong_example: "Is very important to practice every day.",
        natural_en: "It is very important to practice every day.",
        explanation_pt: "Em inglês, quase toda oração declarativa exige um sujeito explícito — use 'it' como sujeito gramatical.",
        tip_pt: "Nunca comece afirmação com 'Is...'; use 'It is...'.",
        prompt_en: "___ took me twenty minutes to find the station.",
        options: ["It", "There", "This is", "No subject"],
        answer: "It",
        confusion_pairs: &[("is", "it is")],
        utterance_patterns: &["is raining", "is very important", "is possible to", "is necessary to"],
        suggested_correction: "Include the dummy subject 'It' (e.g., 'It is raining', 'It is important').",
    },
    ContrastiveEntry {
        id: "l1-syn-double-negative",
        category: ContrastiveCategory::SyntaxTransfer,
        title_pt: "Sem dupla negação",
        pt_br_pattern: "Usar duas negações na mesma frase ('I don't know nothing')",
        wrong_example: "I don't know nothing about that bug.",
        natural_en: "I don't know anything about that bug.",
        explanation_pt: "No inglês padrão, uma única marca negativa basta: com 'don't/didn't', use 'anything/anyone/anywhere'.",
        tip_pt: "Negativo + any- (don't know anything) OU afirmativo + no- (know nothing).",
        prompt_en: "She didn't tell ___ about the surprise party.",
        options: ["anyone", "no one", "nobody", "nothing"],
        answer: "anyone",
        confusion_pairs: &[("nothing", "anything"), ("nobody", "anyone")],
        utterance_patterns: &["don't know nothing", "do not know nothing", "didn't see nothing", "didn't do nothing", "don't have nothing"],
        suggested_correction: "Avoid double negatives: use 'anything / anyone' after 'don't / didn't'.",
    },
    ContrastiveEntry {
        id: "l1-syn-adj-before-noun",
        category: ContrastiveCategory::SyntaxTransfer,
        title_pt: "Adjetivo antes do substantivo",
        pt_br_pattern: "Colocar o adjetivo depois do substantivo ('a car red')",
        wrong_example: "We bought a house big near the park.",
        natural_en: "We bought a big house near the park.",
        explanation_pt: "Em inglês, o adjetivo vem antes do substantivo e não vai para o plural ('big houses', não 'bigs houses').",
        tip_pt: "Ordem fixa: Adjetivo + Substantivo (a red car, good ideas).",
        prompt_en: "Choose the natural noun phrase:",
        options: ["a reliable local guide", "a guide local reliable", "a local guide reliable", "a reliables local guide"],
        answer: "a reliable local guide",
        confusion_pairs: &[("car red", "red car"), ("house big", "big house")],
        utterance_patterns: &["car red", "house big", "idea good", "problem big", "meeting important"],
        suggested_correction: "Place the adjective before the noun (e.g., 'a big house', 'an important meeting').",
    },
    ContrastiveEntry {
        id: "l1-syn-do-support",
        category: ContrastiveCategory::SyntaxTransfer,
        title_pt: "Auxiliar Do/Does/Did em perguntas",
        pt_br_pattern: "Fazer pergunta apenas com entonação sem auxiliar ('You like coffee?')",
        wrong_example: "Where you live in Brazil?",
        natural_en: "Where do you live in Brazil?",
        explanation_pt: "Perguntas no Present/Past Simple com verbos de ação exigem o auxiliar 'do', 'does' ou 'did' antes do sujeito.",
        tip_pt: "WH + do/does/did + sujeito + verbo base.",
        prompt_en: "What time ___ the store close on Saturdays?",
        options: ["does", "is", "do", "no auxiliary"],
        answer: "does",
        confusion_pairs: &[("where you", "where do you"), ("what you", "what do you")],
        utterance_patterns: &["where you live", "what you think", "why you left", "how you know"],
        suggested_correction: "Add the auxiliary 'do/does/did' before the subject in questions.",
    },
    ContrastiveEntry {
        id: "l1-syn-people-are-and-agree",
        category: ContrastiveCategory::SyntaxTransfer,
        title_pt: "'People are' e 'I agree'",
        pt_br_pattern: "Usar 'people is' ou 'I am agree'",
        wrong_example: "I am agree that people is very friendly here.",
        natural_en: "I agree that people are very friendly here.",
        explanation_pt: "'People' é plural em inglês ('people are'); 'agree' já é verbo principal ('I agree', nunca 'I am agree').",
        tip_pt: "People are (plural); I agree (sem 'am').",
        prompt_en: "Most ___ that clear documentation saves hours of debugging.",
        options: ["people agree", "people is agree", "people agrees", "peoples agree"],
        answer: "people agree",
        confusion_pairs: &[("i am agree", "i agree"), ("people is", "people are")],
        utterance_patterns: &["i am agree", "i'm agree", "people is"],
        suggested_correction: "Use 'I agree' (no 'am') and 'people are' (plural).",
    },
    // ================= 5. PHONOLOGY (6) =================
    ContrastiveEntry {
        id: "l1-pho-th-dental",
        category: ContrastiveCategory::Phonology,
        title_pt: "TH dental (/θ/ e /ð/)",
        pt_br_pattern: "Trocar 'th' por /t/, /d/, /s/ ou /f/ ('think' -> 'tink/sink')",
        wrong_example: "I sink dis is tree dollars.",
        natural_en: "I think this is three dollars.",
        explanation_pt: "Para /θ/ ('think', 'three') e /ð/ ('this', 'that'), encoste suavemente a ponta da língua entre os dentes superiores e inferiores.",
        tip_pt: "Sopre o ar com a língua entre os dentes: sem voz (/θ/) em 'think', com voz (/ð/) em 'this'.",
        prompt_en: "Which pair contrasts /θ/ (voiceless th) with /s/?",
        options: ["think / sink", "this / these", "tree / tea", "ship / sheep"],
        answer: "think / sink",
        confusion_pairs: &[("sink", "think"), ("tink", "think"), ("dis", "this"), ("tree", "three")],
        utterance_patterns: &["i sink that", "dis is"],
        suggested_correction: "Place your tongue lightly between your teeth for 'th' (/θ/ in think, /ð/ in this).",
    },
    ContrastiveEntry {
        id: "l1-pho-ship-sheep",
        category: ContrastiveCategory::Phonology,
        title_pt: "Vogal tensa vs relaxada (/ɪ/ vs /iː/)",
        pt_br_pattern: "Pronunciar 'ship/sheep' ou 'live/leave' com o mesmo /i/",
        wrong_example: "I want to leave in a quiet neighborhood. (querendo dizer 'live')",
        natural_en: "I want to live in a quiet neighborhood.",
        explanation_pt: "Em inglês, /ɪ/ ('live', 'ship', 'sit') é curta e relaxada; /iː/ ('leave', 'sheep', 'seat') é tensa e mais longa.",
        tip_pt: "Relaxe os lábios em 'live / ship / bit'; sorria levemente em 'leave / sheep / beat'.",
        prompt_en: "We ___ in Porto Alegre, and our flight will ___ at 8 a.m.",
        options: ["live / leave", "leave / live", "life / leave", "live / left"],
        answer: "live / leave",
        confusion_pairs: &[("leave", "live"), ("sheep", "ship"), ("seat", "sit"), ("beach", "bitch")],
        utterance_patterns: &["leave in brazil", "leave in sao paulo", "leave in a house"],
        suggested_correction: "Use short /ɪ/ for 'live' (morar) and tense /iː/ for 'leave' (partir).",
    },
    ContrastiveEntry {
        id: "l1-pho-final-ed",
        category: ContrastiveCategory::Phonology,
        title_pt: "Terminação regular -ed (/t/, /d/, /ɪd/)",
        pt_br_pattern: "Pronunciar uma sílaba extra em todo -ed ('work-ed' em 2 sílabas)",
        wrong_example: "Pronouncing 'worked' as /ˈwɜːr.kɪd/ (2 syllables).",
        natural_en: "Pronounce 'worked' as /wɜːrkt/ (1 syllable, ending in /t/).",
        explanation_pt: "Só adicionamos a sílaba /ɪd/ quando o verbo termina em som de /t/ ou /d/ ('wanted', 'decided'). Nos demais, o -ed vira /t/ ou /d/ seco.",
        tip_pt: "Terminou em T/D -> /ɪd/ (wanted); som surdo -> /t/ (worked); som sonoro -> /d/ (played).",
        prompt_en: "Which past-tense verb adds an extra /ɪd/ syllable?",
        options: ["decided", "worked", "watched", "played"],
        answer: "decided",
        confusion_pairs: &[("workid", "worked"), ("playid", "played")],
        utterance_patterns: &[],
        suggested_correction: "Only add an extra /ɪd/ syllable after /t/ or /d/ stems (e.g., wanted, decided).",
    },
    ContrastiveEntry {
        id: "l1-pho-initial-h-r",
        category: ContrastiveCategory::Phonology,
        title_pt: "H inicial vs R retroflexo (/h/ vs /ɹ/)",
        pt_br_pattern: "Pronunciar R inicial como o R forte brasileiro ('rat' soando como 'hat')",
        wrong_example: "Pronouncing 'red' like 'head' or 'rabbit' like 'habit'.",
        natural_en: "Use breathy /h/ for 'head' and curled-tongue /ɹ/ for 'red'.",
        explanation_pt: "O 'h' inicial em inglês soa como um sopro leve ('hat'); o 'r' inicial é feito enrolando a língua para trás sem raspar a garganta ('rat').",
        tip_pt: "R de 'red/right' lembra o R caipira (porta), nunca o R de 'rato'.",
        prompt_en: "Which pair tests the English initial /h/ vs /ɹ/ contrast?",
        options: ["hat / rat", "cat / bat", "pat / mat", "sat / fat"],
        answer: "hat / rat",
        confusion_pairs: &[("hat", "rat"), ("head", "red"), ("habit", "rabbit")],
        utterance_patterns: &[],
        suggested_correction: "Curl the tongue back for initial /ɹ/ (red, right) and keep /h/ breathy (head, hat).",
    },
    ContrastiveEntry {
        id: "l1-pho-epenthesis",
        category: ContrastiveCategory::Phonology,
        title_pt: "Epêntese vocálica final ('stop-ee', 'laptop-ee')",
        pt_br_pattern: "Adicionar um /i/ extra após consoantes finais mudas ('stop', 'back', 'laptop')",
        wrong_example: "Saying 'laptop-ee' or 'Facebook-ee' with an extra vowel.",
        natural_en: "End cleanly on the consonant stop: /ˈlæp.tɑːp/, /stɑːp/.",
        explanation_pt: "No português brasileiro, consoantes finais como p, t, k, b, d, g costumam ganhar um 'i' de apoio. Em inglês, segure a consoante seca no final.",
        tip_pt: "Feche os lábios ou a língua no som final e corte o ar sem soltar um 'i'.",
        prompt_en: "When saying 'laptop' in English, how many syllables should it have?",
        options: ["2 (lap-top)", "3 (lap-to-pee)", "4 (la-pi-to-pi)", "1 (lap)"],
        answer: "2 (lap-top)",
        confusion_pairs: &[],
        utterance_patterns: &[],
        suggested_correction: "Stop cleanly on final consonants (p, t, k, b, d, g) without adding a trailing /i/ vowel.",
    },
    ContrastiveEntry {
        id: "l1-pho-dark-l",
        category: ContrastiveCategory::Phonology,
        title_pt: "L final ('feel' vs 'few')",
        pt_br_pattern: "Vocalizar o L final como /w/ ('feel' soando como 'few', 'call' como 'cow')",
        wrong_example: "Pronouncing 'feel' like 'few' or 'bill' like 'biu'.",
        natural_en: "Raise the tongue tip toward the ridge behind upper teeth for dark /ɫ/.",
        explanation_pt: "No português brasileiro, o L em fim de sílaba vira som de 'u'. Em inglês, o L final ('feel', 'call', 'email') mantém contato ou elevação da língua.",
        tip_pt: "Toque a ponta da língua atrás dos dentes superiores no final de 'feel', 'call' e 'email'.",
        prompt_en: "Which pair highlights the PT-BR final-L vocalization trap?",
        options: ["feel / few", "fill / full", "fell / fail", "file / foil"],
        answer: "feel / few",
        confusion_pairs: &[("few", "feel"), ("cow", "call")],
        utterance_patterns: &[],
        suggested_correction: "Keep the tongue raised for final dark L (/ɫ/) so 'feel' stays distinct from 'few'.",
    },
];

/// Returns the number of curated PT-BR → EN contrastive entries (32).
pub fn contrastive_catalog_len() -> usize {
    CATALOG.len()
}

fn entry_to_hit(entry: &ContrastiveEntry) -> L1InterferenceHit {
    L1InterferenceHit {
        id: entry.id.to_string(),
        category: entry.category,
        pt_br_pattern: entry.pt_br_pattern.to_string(),
        wrong_example: entry.wrong_example.to_string(),
        natural_en: entry.natural_en.to_string(),
        explanation_pt: entry.explanation_pt.to_string(),
        tip_pt: entry.tip_pt.to_string(),
    }
}

fn contains_phrase(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    let hay = format!(" {} ", haystack.to_ascii_lowercase());
    let ndl = format!(" {} ", needle.to_ascii_lowercase());
    if hay.contains(&ndl) {
        return true;
    }
    // Also match with punctuation boundaries by normalizing non-alphanumeric to spaces.
    let clean_hay: String = haystack
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '\'' { c.to_ascii_lowercase() } else { ' ' })
        .collect();
    let clean_hay = format!(" {} ", clean_hay.split_whitespace().collect::<Vec<_>>().join(" "));
    clean_hay.contains(&ndl)
}

/// Deterministically detects PT-BR → EN L1 interference between a learner's `response`
/// and the `expected` English target (plus optional `sentence` context).
pub fn detect_l1_interference(
    response: &str,
    expected: &str,
    sentence: Option<&str>,
) -> Option<L1InterferenceHit> {
    let resp_lower = response.trim().to_ascii_lowercase();
    let exp_lower = expected.trim().to_ascii_lowercase();
    if resp_lower.is_empty() {
        return None;
    }
    if resp_lower == exp_lower {
        return None;
    }

    let combined_expected = match sentence {
        Some(s) if !s.trim().is_empty() => format!("{} {}", exp_lower, s.to_ascii_lowercase()),
        _ => exp_lower.clone(),
    };

    // 1. Direct confusion pair match: learner used the PT-BR trap word while expected contains the natural word.
    for entry in &CATALOG {
        for &(trap, target) in entry.confusion_pairs {
            if contains_phrase(&resp_lower, trap)
                && contains_phrase(&combined_expected, target)
                && !contains_phrase(&exp_lower, trap)
            {
                return Some(entry_to_hit(entry));
            }
        }
    }

    // 2. Utterance pattern match directly inside the learner's response.
    for entry in &CATALOG {
        for &pattern in entry.utterance_patterns {
            if contains_phrase(&resp_lower, pattern) {
                return Some(entry_to_hit(entry));
            }
        }
    }

    None
}

/// Scans a free-form English utterance (e.g. from Roleplay) for harvestable PT-BR L1 traps.
pub fn detect_l1_traps_in_utterance(text: &str) -> Vec<HarvestableError> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }

    let mut hits = Vec::new();
    let mut seen_ids = HashSet::new();

    for entry in &CATALOG {
        for &pattern in entry.utterance_patterns {
            if contains_phrase(trimmed, pattern) && seen_ids.insert(entry.id) {
                // Special guard for "years old" pattern so "I am 28 years old" isn't flagged.
                if entry.id == "l1-col-be-age-states"
                    && pattern == "years old"
                    && !trimmed.to_ascii_lowercase().contains("have ")
                    && !trimmed.to_ascii_lowercase().contains("has ")
                {
                    seen_ids.remove(entry.id);
                    continue;
                }
                // Guard for "is raining" / "is very important" when preceded by "it".
                if entry.id == "l1-syn-dummy-it"
                    && (contains_phrase(trimmed, &format!("it {pattern}"))
                        || contains_phrase(trimmed, &format!("that {pattern}"))
                        || contains_phrase(trimmed, &format!("this {pattern}")))
                {
                    seen_ids.remove(entry.id);
                    continue;
                }
                hits.push(HarvestableError {
                    hit: entry_to_hit(entry),
                    matched_fragment: pattern.to_string(),
                    suggested_correction: entry.suggested_correction.to_string(),
                });
                break;
            }
        }
    }

    hits
}

/// Lists curated PT-BR → EN contrastive drills (up to `limit`).
pub fn list_contrastive_drills(limit: usize) -> Vec<ContrastiveDrill> {
    CATALOG
        .iter()
        .take(limit)
        .map(|e| ContrastiveDrill {
            id: e.id.to_string(),
            category: e.category,
            title_pt: e.title_pt.to_string(),
            pt_br_trap: e.pt_br_pattern.to_string(),
            prompt_en: e.prompt_en.to_string(),
            wrong_sentence: e.wrong_example.to_string(),
            correct_sentence: e.natural_en.to_string(),
            options: e.options.iter().map(|s| (*s).to_string()).collect(),
            answer: e.answer.to_string(),
            explanation_pt: e.explanation_pt.to_string(),
            tip_pt: e.tip_pt.to_string(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_has_32_items_across_all_5_categories() {
        assert_eq!(contrastive_catalog_len(), 32);
        let drills = list_contrastive_drills(64);
        assert_eq!(drills.len(), 32);
        let categories: HashSet<ContrastiveCategory> = drills.iter().map(|d| d.category).collect();
        assert_eq!(categories.len(), 5);
        for d in &drills {
            assert_eq!(d.options.len(), 4);
            assert!(d.options.contains(&d.answer));
        }
    }

    #[test]
    fn detects_false_cognates_prepositions_and_collocations() {
        let hit = detect_l1_interference("actually", "currently", None)
            .expect("must catch actually/currently");
        assert_eq!(hit.category, ContrastiveCategory::FalseCognate);
        assert_eq!(hit.id, "l1-fc-actually-currently");

        let prep = detect_l1_interference("depend of", "depend on", None)
            .expect("must catch depend of");
        assert_eq!(prep.category, ContrastiveCategory::Preposition);

        let col = detect_l1_interference("say", "tell", Some("Please tell me the time."))
            .expect("must catch say/tell");
        assert_eq!(col.category, ContrastiveCategory::Collocation);

        assert!(detect_l1_interference("currently", "currently", None).is_none());
    }

    #[test]
    fn harvests_multiple_l1_traps_from_roleplay_utterance() {
        let utterance =
            "Actually I work here and it depends of my team, and I don't know nothing about the delay.";
        let harvested = detect_l1_traps_in_utterance(utterance);
        let ids: HashSet<&str> = harvested.iter().map(|h| h.hit.id.as_str()).collect();
        assert!(ids.contains("l1-fc-actually-currently"));
        assert!(ids.contains("l1-prep-depend-on"));
        assert!(ids.contains("l1-syn-double-negative"));

        // Natural English should not trigger dummy-it false positive
        let natural = "It is raining outside and I am 28 years old.";
        assert!(detect_l1_traps_in_utterance(natural).is_empty());
    }
}
