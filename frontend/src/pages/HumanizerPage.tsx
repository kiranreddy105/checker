import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Copy,
  FileText,
  Info,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { ModeHonestyBanner } from '../components/ui/Badges';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { documentsApi, writingApi } from '../services/api';
import type { DocumentItem, WritingQuality } from '../types';

const STYLES = [
  { id: 'natural', label: 'Natural & Conversational' },
  { id: 'academic', label: 'Academic & Research' },
  { id: 'professional', label: 'Professional' },
  { id: 'simple', label: 'Simple English' },
  { id: 'formal', label: 'Formal' },
  { id: 'concise', label: 'Concise' },
  { id: 'ieee', label: 'IEEE Research Paper' },
  { id: 'journal', label: 'Academic Journal' },
  { id: 'thesis', label: 'Thesis & Dissertation' },
  { id: 'technical', label: 'Technical Documentation' },
];

export default function HumanizerPage() {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [sourceText, setSourceText] = useState('');
  const [revisedText, setRevisedText] = useState('');
  const [style, setStyle] = useState('natural');
  const [formality, setFormality] = useState(3);
  const [complexity, setComplexity] = useState(3);
  const [vocabulary, setVocabulary] = useState(3);
  const [conciseness, setConciseness] = useState(3);
  const [preserveTone, setPreserveTone] = useState(true);

  const [loading, setLoading] = useState(false);
  const [isDemo, setIsDemo] = useState<boolean | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [showControls, setShowControls] = useState(false);

  const [beforeQuality, setBeforeQuality] = useState<WritingQuality | null>(null);
  const [afterQuality, setAfterQuality] = useState<WritingQuality | null>(null);

  useEffect(() => {
    documentsApi
      .list({ per_page: 30 })
      .then((res) => setDocuments(res.documents))
      .catch(() => {});
  }, []);

  const handleLoadDocument = async (docId: number) => {
    try {
      const doc = await documentsApi.get(docId);
      if (doc.extracted_text) {
        setSourceText(doc.extracted_text);
        toast.success(`Loaded "${doc.document_name}"`);
      } else {
        toast.error('Document has no extracted text yet');
      }
    } catch {
      toast.error('Could not load document');
    }
  };

  const handleRefine = async () => {
    if (!sourceText.trim()) {
      toast.error('Paste text or load a document first');
      return;
    }
    setLoading(true);
    try {
      const [res, qBefore] = await Promise.all([
        writingApi.humanize({
          text: sourceText,
          style,
          formality_level: formality,
          sentence_complexity: complexity,
          vocabulary_level: vocabulary,
          conciseness,
          preserve_tone: preserveTone,
        }),
        writingApi.qualityAnalysis(sourceText),
      ]);
      setRevisedText(res.revised_text);
      setIsDemo(Boolean(res.is_demo));
      setSummary(res.changes_summary || null);
      setBeforeQuality(qBefore);

      if (res.revised_text?.trim()) {
        const qAfter = await writingApi.qualityAnalysis(res.revised_text);
        setAfterQuality(qAfter);
      }
      toast.success('Text refined for clarity and natural flow');
    } catch {
      toast.error('Text refinement failed');
    } finally {
      setLoading(false);
    }
  };

  const wordStats = useMemo(() => {
    const beforeWords = sourceText.trim() ? sourceText.trim().split(/\s+/).length : 0;
    const afterWords = revisedText.trim() ? revisedText.trim().split(/\s+/).length : 0;
    return { beforeWords, afterWords };
  }, [sourceText, revisedText]);

  const copyOutput = () => {
    if (!revisedText) return;
    navigator.clipboard.writeText(revisedText);
    toast.success('Copied refined text');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-purple-400" />
            {t('humanizer.title')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            {t('humanizer.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowControls((v) => !v)}
          className="btn-secondary !text-xs"
        >
          <SlidersHorizontal className="w-4 h-4 text-blue-400" />
          {showControls ? 'Hide Fine Controls' : 'Tone & Complexity Controls'}
        </button>
      </div>

      {/* Integrity Notice */}
      <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-200">
        <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
        <span>
          <strong>Academic Clarity Focus:</strong> ScribeGuard AI improves sentence rhythm, transitions, and readability
          while keeping equations, numerical data, and citations intact. It never advertises guaranteed AI-detector
          bypass or authorship misrepresentation.
        </span>
      </div>

      {isDemo !== null && <ModeHonestyBanner isDemo={isDemo} mode="llm" customMessage={summary || undefined} />}

      {/* Style & Document Bar */}
      <div className="glass-card space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5 space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Writing Style / Research Mode</label>
            <select value={style} onChange={(e) => setStyle(e.target.value)} className="input-field">
              {STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-400" />
              Load from Uploaded Document (optional)
            </label>
            <select
              defaultValue=""
              onChange={(e) => e.target.value && handleLoadDocument(Number(e.target.value))}
              className="input-field"
            >
              <option value="">-- Paste below or select document --</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.document_name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <button type="button" onClick={handleRefine} disabled={loading} className="btn-primary w-full">
              <Sparkles className="w-4 h-4" />
              {loading ? 'Refining...' : 'Refine Writing'}
            </button>
          </div>
        </div>

        {showControls && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-3 border-t border-slate-800 text-xs">
            {[
              { label: 'Formality', val: formality, set: setFormality },
              { label: 'Sentence Complexity', val: complexity, set: setComplexity },
              { label: 'Vocabulary Level', val: vocabulary, set: setVocabulary },
              { label: 'Conciseness', val: conciseness, set: setConciseness },
            ].map((ctl) => (
              <div key={ctl.label} className="space-y-1">
                <div className="flex justify-between text-slate-300">
                  <span>{ctl.label}</span>
                  <span className="font-mono text-blue-300">{ctl.val}/5</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={ctl.val}
                  onChange={(e) => ctl.set(Number(e.target.value))}
                  className="w-full accent-purple-500"
                />
              </div>
            ))}
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer pt-3">
              <input
                type="checkbox"
                checked={preserveTone}
                onChange={(e) => setPreserveTone(e.target.checked)}
                className="accent-purple-600 rounded"
              />
              Preserve author tone
            </label>
          </div>
        )}
      </div>

      {/* Before vs After Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <motion.div
          initial={reduced ? false : { opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          className="glass-card space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Before · Original Text</span>
            <span className="text-xs text-slate-400">{wordStats.beforeWords} words</span>
          </div>
          <textarea
            rows={13}
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="Paste awkward, overly robotic, or draft academic text here..."
            className="input-field resize-y text-sm leading-relaxed"
          />
          {beforeQuality && (
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-center text-xs">
              <div className="p-2 rounded-lg bg-[#0a0f2c]">
                <div className="text-slate-400">Quality</div>
                <div className="font-bold text-white">{beforeQuality.overall_score}/100</div>
              </div>
              <div className="p-2 rounded-lg bg-[#0a0f2c]">
                <div className="text-slate-400">Readability</div>
                <div className="font-bold text-white">{beforeQuality.readability_score}</div>
              </div>
              <div className="p-2 rounded-lg bg-[#0a0f2c]">
                <div className="text-slate-400">Grammar Issues</div>
                <div className="font-bold text-amber-300">{beforeQuality.grammar_issue_count}</div>
              </div>
            </div>
          )}
        </motion.div>

        <motion.div
          initial={reduced ? false : { opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          className="glass-card space-y-3 border-blue-500/30"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5">
              <ArrowLeftRight className="w-3.5 h-3.5" />
              After · Refined Text
            </span>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400">{wordStats.afterWords} words</span>
              <button
                type="button"
                onClick={copyOutput}
                disabled={!revisedText}
                className="text-xs text-blue-300 hover:text-white flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
            </div>
          </div>
          <textarea
            rows={13}
            value={revisedText}
            onChange={(e) => setRevisedText(e.target.value)}
            placeholder="Your refined, natural-sounding text will appear here for manual editing..."
            className="input-field resize-y text-sm leading-relaxed"
          />
          {afterQuality && (
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-center text-xs">
              <div className="p-2 rounded-lg bg-[#0a0f2c]">
                <div className="text-slate-400">Quality</div>
                <div className="font-bold text-emerald-300">{afterQuality.overall_score}/100</div>
              </div>
              <div className="p-2 rounded-lg bg-[#0a0f2c]">
                <div className="text-slate-400">Readability</div>
                <div className="font-bold text-emerald-300">{afterQuality.readability_score}</div>
              </div>
              <div className="p-2 rounded-lg bg-[#0a0f2c]">
                <div className="text-slate-400">Grammar Issues</div>
                <div className="font-bold text-emerald-300">{afterQuality.grammar_issue_count}</div>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}
