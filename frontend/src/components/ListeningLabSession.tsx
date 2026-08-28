import type { FormEvent } from 'react';

import { strings } from '../content/strings';
import type { TrainingMode } from './trainingModes';
import SessionHeader from './SessionHeader';
import { useListeningSession } from './useListeningSession';

interface ListeningLabSessionProps {
  userId?: string;
  onExit?: () => void;
  onModeChange?: (mode: TrainingMode) => void;
}

const ListeningLabSession = ({ userId, onExit, onModeChange }: ListeningLabSessionProps) => {
  const state = useListeningSession(userId);
  const text = strings.session.listening;
  const completed = state.feedback?.correct === true;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void state.submit();
  };

  return (
    <div className="relative min-h-screen" data-testid="listening-container">
      <SessionHeader
        activeMode="listening"
        title={text.title}
        description={text.subtitle}
        onModeChange={onModeChange}
        onExit={onExit}
      />
      <main className="adaptive-frame-medium py-5 sm:py-8">
        {!state.card ? (
          <section className="surface-panel px-6 py-20 text-center">
            {state.error ? (
              <>
                <h2 className="text-lg font-semibold text-white">{text.loadError}</h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-gray-400">{state.error}</p>
                <button className="btn btn-primary mt-5" onClick={() => void state.load()}>Tentar novamente</button>
              </>
            ) : <p className="text-sm text-gray-400">{text.loading}</p>}
          </section>
        ) : (
          <div className="mx-auto grid max-w-4xl gap-4">
            <section className="surface-panel overflow-hidden" aria-labelledby="listening-prompt">
              <div className="border-b border-white/[0.07] px-5 py-4 sm:px-7">
                <p className="eyebrow">Áudio primeiro</p>
                <h2 id="listening-prompt" className="mt-1 text-xl font-semibold text-white sm:text-2xl">{text.prompt}</h2>
                <p className="mt-2 text-sm text-gray-400">O texto só aparece depois do acerto. Repetir o estímulo não conta como pista.</p>
              </div>

              <div className="grid place-items-center gap-5 px-5 py-9 text-center sm:px-7 sm:py-12">
                <button
                  type="button"
                  onClick={() => void state.play()}
                  disabled={state.isPlaying}
                  className="group flex size-28 items-center justify-center rounded-full border border-amber-300/25 bg-amber-300/10 text-amber-100 shadow-[0_0_45px_rgba(251,191,36,0.10)] transition hover:-translate-y-0.5 hover:bg-amber-300/15 disabled:translate-y-0 sm:size-32"
                  aria-label={state.stimulusPlays ? text.replay : text.play}
                  data-testid="listening-play"
                >
                  <svg viewBox="0 0 24 24" className="size-11" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13v-2a7 7 0 0 1 14 0v2M7 13H5a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h2v-6Zm10 0h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2v-6Z" />
                  </svg>
                </button>
                <div>
                  <strong className="block text-sm text-gray-100">{state.isPlaying ? text.playing : state.stimulusPlays ? text.replay : text.play}</strong>
                  <span className="mt-1 block text-xs text-gray-500" aria-live="polite">{text.plays(state.stimulusPlays)}</span>
                </div>

                <form onSubmit={handleSubmit} className="w-full max-w-xl">
                  <label htmlFor="listening-answer" className="sr-only">{text.inputPlaceholder}</label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="listening-answer"
                      data-testid="listening-input"
                      value={state.answer}
                      onChange={(event) => state.setAnswer(event.target.value)}
                      disabled={state.stimulusPlays < 1 || completed || state.isSubmitting}
                      className="input min-w-0 flex-1 text-center text-lg sm:text-left"
                      placeholder={state.stimulusPlays < 1 ? 'Ouça a frase para liberar a resposta' : text.inputPlaceholder}
                      autoComplete="off"
                      spellCheck={false}
                      autoFocus={state.stimulusPlays > 0}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary shrink-0"
                      disabled={!state.answer.trim() || state.stimulusPlays < 1 || completed || state.isSubmitting}
                    >
                      {text.submit}
                    </button>
                  </div>
                </form>
              </div>
            </section>

            {state.feedback && (
              <section className={`surface-card p-5 ${completed ? 'border-emerald-400/25' : 'border-amber-400/25'}`} aria-live="polite">
                <h3 className={`font-semibold ${completed ? 'text-emerald-100' : 'text-amber-100'}`}>
                  {completed ? text.correct : text.incorrect}
                </h3>
                {completed ? (
                  <div className="mt-4 border-t border-white/[0.07] pt-4">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-gray-500">{text.transcript}</span>
                    <p className="mt-1 text-lg leading-8 text-white">{state.feedback.sentence_full}</p>
                    {state.card.sentence_translation_pt && <p className="mt-2 text-sm text-gray-400">{state.card.sentence_translation_pt}</p>}
                    <button className="btn btn-primary mt-5" onClick={() => void state.load(state.card?.card_id)}>{text.next}</button>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-gray-400">
                    Dica de significado: <strong className="text-gray-200">{state.card.word_translation_pt || 'use o contexto sonoro da frase'}</strong>
                  </p>
                )}
              </section>
            )}

            {state.error && state.card && (
              <p className="rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-100" role="alert">{state.error}</p>
            )}
          </div>
        )}
      </main>
    </div>
  );
};

export default ListeningLabSession;
