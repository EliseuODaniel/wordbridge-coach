/**
 * strings — módulo central de textos em PT-BR.
 *
 * Convenção:
 * - Este é o único lugar onde vivem textos de chrome (botões, estados, modais, gráficos).
 * - Conteúdo de estudo (frases, palavras, temas) permanece no idioma-alvo e não entra aqui.
 * - Textos travados por E2E (seção 2.4 do UX_REFACTOR_PLAN.md) só mudam junto com o spec.
 * - Adoção é incremental: cada fatia migra só as strings que toca. Import:
 *     import { strings } from '../content/strings';
 */

export const strings = {
  common: {
    retry: 'Tentar novamente',
    cancel: 'Cancelar',
    confirm: 'Confirmar',
    close: 'Fechar',
    save: 'Salvar',
    delete: 'Excluir',
    edit: 'Editar',
    loading: 'Carregando…',
    saving: 'Salvando…',
    error: 'Algo deu errado',
    errorGeneric: 'Não foi possível completar a ação. Tente novamente.',
    empty: 'Nenhum dado disponível',
    backToProfiles: 'Trocar de perfil',
    newConversation: 'Nova conversa',
  },
  modes: {
    spec4: {
      label: 'Revisão guiada',
      shortLabel: 'Revisão',
      description: 'Recupere a palavra com contexto, áudio e repetição espaçada.',
    },
    lingvist: {
      label: 'Cloze adaptativo',
      shortLabel: 'Cloze',
      description: 'Digite no meio da frase e receba pistas progressivas.',
    },
    chat: {
      label: 'Chat Coach',
      shortLabel: 'Conversa',
      description: 'Pratique produção livre com orientação em tempo real.',
    },
  } as const,
  session: {
    spec4: {
      title: 'Revisão guiada',
      subtitle: 'Recuperação ativa · repetição espaçada · contexto',
      loadingCard: 'Preparando a atividade…',
      emptyNoCard: 'Nenhuma atividade disponível no momento.',
      emptyNoCardHint: 'Volte mais tarde ou troque de modo.',
      errorLoad: 'Não foi possível carregar a atividade.',
      errorSubmit: 'Não foi possível enviar a resposta.',
      submitLabel: 'Conferir',
      audioWord: 'Ouvir palavra',
      audioSentence: 'Ouvir frase',
      audioWordAria: 'Reproduzir pronúncia da palavra',
      audioSentenceAria: 'Reproduzir pronúncia da frase completa',
      playingAudio: 'reproduzindo áudio',
      autoAdvance: 'Próximo card em',
      skipAdvance: 'Avançar agora',
      pauseAdvance: 'Pausar avanço automático',
      goalReachedTitle: 'Meta do dia concluída!',
      goalReachedDesc: 'Você atingiu sua meta de palavras novas hoje.',
    },
    lingvist: {
      title: 'Cloze adaptativo',
      subtitle: 'Produção escrita · pistas progressivas · áudio',
      loadingCard: 'Preparando a próxima frase…',
      errorLoad: 'Não foi possível carregar a atividade.',
      skipAudio: 'Pular áudio',
      playingAudio: 'reproduzindo áudio',
    },
    chat: {
      title: 'Chat Coach',
      emptyTitle: 'Comece uma conversa',
      emptyDescription:
        'Escreva no idioma que está estudando. O coach acompanha sua produção e oferece apoio durante a conversa.',
      composerPlaceholder: 'Escreva sua mensagem…',
      sendLabel: 'Enviar',
      jumpToLatest: 'Ir para a última mensagem',
      historyTitle: 'Histórico de conversas',
      historyEmpty: 'Nenhuma conversa ainda.',
      historyEmptyHint: 'Inicie uma conversa para ver o histórico aqui.',
      draftDiscardTitle: 'Sair da conversa?',
      draftDiscardBody: 'O rascunho atual será descartado.',
      ghostHint: 'Tab para aceitar',
      connecting: 'Conectando à conversa…',
      reconnecting: 'Reconectando à conversa… Seu texto será preservado.',
      reconnectFailed: 'Não foi possível restabelecer a conexão.',
      messagePreserved: 'A mensagem não foi enviada porque a conexão caiu. Seu texto foi preservado.',
      startError: 'Não foi possível iniciar a conversa. Tente novamente.',
      openError: 'Não foi possível abrir esta conversa. Tente novamente.',
    },
  },
  hints: {
    title: 'Pistas',
    size: 'Tamanho',
    firstLetter: 'Primeira letra',
    reveal: 'Revelação',
    wordInPt: 'Palavra em português',
    sentenceInPt: 'Frase em português',
    answer: 'Resposta',
    unavailable: 'Indisponível',
  },
  insights: {
    title: 'Insights e progresso',
    tooltip: 'Explore frequência, desempenho recente, temas e evolução ao longo do tempo.',
    show: 'Explorar',
    hide: 'Ocultar',
    frequency: {
      title: 'Frequência da palavra',
      noData: 'Sem dados de frequência para esta palavra.',
      error: 'Não foi possível carregar os dados de frequência.',
      rank: 'Posição',
      coverageLabel: 'Cobertura até aqui',
      topLabel: 'entre as mais frequentes',
    },
    performance: {
      title: 'Desempenho recente',
      noData: 'Ainda não há dados suficientes.',
      error: 'Não foi possível carregar o desempenho recente.',
    },
    themes: {
      title: 'Temas por desempenho',
      noData: 'Sem dados de temas ainda.',
      error: 'Não foi possível carregar os temas.',
      legendPoor: 'Precisa atenção',
      legendFair: 'Em progresso',
      legendGood: 'Bem',
    },
    progress: {
      title: 'Progresso ao longo do tempo',
      noData: 'Sem dados de progresso ainda.',
      error: 'Não foi possível carregar o progresso.',
      vocabulary: 'Vocabulário',
      accuracy: 'Precisão',
    },
  },
  profile: {
    chooseTitle: 'Escolha seu perfil',
    chooseSubtitle: 'Continue de onde parou ou comece uma nova jornada.',
    continueStudying: 'Continuar estudando',
    newProfile: 'Novo perfil',
    newProfileTitle: 'Prepare seu plano de estudo',
    nameLabel: 'Como devemos chamar você?',
    namePlaceholder: 'Seu nome ou apelido',
    targetLanguageLabel: 'Idioma que quero aprender',
    nativeLanguageLabel: 'Meu idioma nativo',
    goalLabel: 'Meta inicial de vocabulário',
    createCta: 'Criar perfil e começar',
    creating: 'Criando perfil…',
    editTitle: 'Editar perfil',
    deleteTitle: 'Excluir este perfil?',
    deleteBody: (name: string) =>
      `Todo o progresso local de "${name}" será removido. Esta ação não pode ser desfeita.`,
    deleteConfirm: 'Excluir perfil',
    lastSession: 'Última sessão',
    statsMastered: 'dominadas',
    statsAccuracy: 'de precisão',
  },
  connection: {
    offline: 'Sem conexão com o servidor.',
    offlineHint: 'Verifique se o backend está no ar e tente novamente.',
    reconnect: 'Reconectar',
  },
  audio: {
    unavailableWord: 'Áudio da palavra indisponível',
    unavailableSentence: 'Áudio da frase indisponível',
    failedWord: 'Não foi possível reproduzir o áudio da palavra',
    failedSentence: 'Não foi possível reproduzir o áudio da frase',
  },
} as const;

export type Strings = typeof strings;
