import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { getSimilarityBand } from '../../utils/formatters';

export function SimilarityBadge({ score }: { score: number }) {
  const band = getSimilarityBand(score);
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${band.bgClass}`}>
      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: band.color }} />
      {score.toFixed(1)}% · {band.label}
    </span>
  );
}

export function ModeHonestyBanner({
  isDemo,
  mode,
  customMessage,
}: {
  isDemo: boolean;
  mode?: 'plagiarism' | 'llm';
  customMessage?: string;
}) {
  if (!isDemo) {
    return (
      <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200">
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">
            {mode === 'llm' ? 'External LLM Provider Active:' : 'External Plagiarism Provider Connected:'}
          </span>{' '}
          {customMessage ||
            (mode === 'llm'
              ? 'Results processed via configured AI writing API while preserving equations, facts, and citations.'
              : 'Results returned by configured external similarity detection API. Always review citations manually.')}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      <div>
        <span className="font-semibold">
          {mode === 'llm' ? 'Local Rule-Based Engine (Demo Mode):' : 'Limited Local & Private-Corpus Check (Demo Mode):'}
        </span>{' '}
        {customMessage ||
          (mode === 'llm'
            ? 'No LLM_API_KEY configured (or external AI disabled in your privacy settings). Deterministic academic refinement applied locally.'
            : 'No external plagiarism API configured. Checks internal overlap, repeated phrases, and your own private documents — not an internet-wide scan.')}
      </div>
    </div>
  );
}

export function ExtractionQualityBanner({
  quality,
  warnings,
  usedOcr,
}: {
  quality: string;
  warnings: string[];
  usedOcr: boolean;
}) {
  if (quality === 'good' && warnings.length === 0) return null;
  const isPoor = quality === 'poor';
  return (
    <div
      className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border text-xs ${
        isPoor
          ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
          : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
      }`}
    >
      {isPoor ? (
        <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
      ) : (
        <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      )}
      <div className="space-y-1">
        <p className="font-semibold">
          Extraction Quality: {quality.toUpperCase()} {usedOcr ? '(OCR Applied)' : ''}
        </p>
        {warnings.map((w, idx) => (
          <p key={idx}>{w}</p>
        ))}
      </div>
    </div>
  );
}
