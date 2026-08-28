import { useEffect, useState, type FormEvent } from 'react';

import { strings } from '../content/strings';
import { getApiErrorMessage } from '../services/apiErrors';
import {
  learningApi,
  type PlacementModality,
  type PlacementResponse,
} from '../services/apiLearning';
import Modal from './ui/Modal';

const MODALITIES: PlacementModality[] = ['reading', 'listening', 'writing', 'speaking'];
const INITIAL_RATINGS: Record<PlacementModality, number> = {
  reading: 2,
  listening: 2,
  writing: 2,
  speaking: 2,
};

interface PlacementModalProps {
  isOpen: boolean;
  userId: string | null;
  onClose: () => void;
  onComplete: (placement: PlacementResponse) => void;
}

export default function PlacementModal({ isOpen, userId, onClose, onComplete }: PlacementModalProps) {
  const [ratings, setRatings] = useState(INITIAL_RATINGS);
  const [result, setResult] = useState<PlacementResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !userId) return;
    let active = true;
    setError(null);
    learningApi.getPlacement(userId)
      .then((placement) => {
        if (!active || !placement) return;
        setResult(placement);
        setRatings(placement.self_report);
      })
      .catch(() => {
        if (active) setResult(null);
      });
    return () => { active = false; };
  }, [isOpen, userId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!userId || loading) return;
    setLoading(true);
    setError(null);
    try {
      const placement = await learningApi.createPlacement(userId, ratings);
      setResult(placement);
      onComplete(placement);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, strings.placement.saveError));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={strings.placement.title}>
      <form className="space-y-5" onSubmit={submit}>
        <p className="text-sm leading-6 text-gray-300">{strings.placement.intro}</p>

        <fieldset className="space-y-4">
          <legend className="sr-only">{strings.placement.scaleLegend}</legend>
          {MODALITIES.map((modality) => (
            <label key={modality} className="block">
              <span className="mb-1.5 flex items-center justify-between gap-3 text-sm font-medium text-gray-200">
                <span>{strings.placement.modalities[modality]}</span>
                <span className="text-xs font-normal text-gray-400">
                  {strings.placement.ratingLabels[ratings[modality] - 1]}
                </span>
              </span>
              <input
                type="range"
                min="1"
                max="5"
                step="1"
                value={ratings[modality]}
                onChange={(event) => setRatings((current) => ({
                  ...current,
                  [modality]: Number(event.target.value),
                }))}
                className="w-full accent-primary-500"
                aria-valuetext={strings.placement.ratingLabels[ratings[modality] - 1]}
              />
            </label>
          ))}
        </fieldset>

        {result && (
          <section className="rounded-2xl border border-primary-400/20 bg-primary-500/10 p-4" aria-live="polite">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-200">
              {strings.placement.provisional}
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <strong className="text-2xl text-white">{result.provisional_cefr}</strong>
              <span className="text-sm text-gray-300">
                {strings.placement.confidence(Math.round(result.confidence * 100))}
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-gray-400">
              {result.objective_evidence_count > 0
                ? strings.placement.blendedEvidence(result.objective_evidence_count)
                : strings.placement.selfReportOnly}
            </p>
          </section>
        )}

        {error && <p className="text-sm text-red-200" role="alert">{error}</p>}

        <div className="flex flex-wrap justify-end gap-3 border-t border-white/[0.07] pt-4">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {strings.common.cancel}
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? strings.common.saving : strings.placement.save}
          </button>
        </div>
      </form>
    </Modal>
  );
}
