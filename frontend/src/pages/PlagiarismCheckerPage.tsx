import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Check,
  Download,
  ExternalLink,
  FileSearch,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { InteractiveScanning3D } from '../components/three/Lazy3D';
import {
  ExtractionQualityBanner,
  ModeHonestyBanner,
  SimilarityBadge,
} from '../components/ui/Badges';
import { DropzoneUploader } from '../components/ui/DropzoneUploader';
import {
  documentsApi,
  plagiarismApi,
  triggerBlobDownload,
  writingApi,
} from '../services/api';
import { getSimilarityBand, hasPassageInDraft, replacePassageInDraft } from '../utils/formatters';
import type {
  DocumentItem,
  MatchedPassage,
  PassageImprovement,
  PlagiarismReport,
} from '../types';

export default function PlagiarismCheckerPage() {
  const { documentId } = useParams();
  const { t } = useTranslation();

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null);
  const [workingDraftText, setWorkingDraftText] = useState('');
  const [report, setReport] = useState<PlagiarismReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanStage, setScanStage] = useState('validating');
  const [scanProgress, setScanProgress] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);

  // Exclusion configuration
  const [excludeQuotes, setExcludeQuotes] = useState(false);
  const [excludeReferences, setExcludeReferences] = useState(false);
  const [excludeCommonPhrases, setExcludeCommonPhrases] = useState(true);

  // Side Passage Improvement Inspector
  const [activePassage, setActivePassage] = useState<MatchedPassage | null>(null);
  const [rewriteMode, setRewriteMode] = useState<'academic' | 'simple' | 'professional'>('academic');
  const [improvement, setImprovement] = useState<PassageImprovement | null>(null);
  const [editedRewrite, setEditedRewrite] = useState('');
  const [improving, setImproving] = useState(false);
  const [savingRevision, setSavingRevision] = useState(false);
  const [lastSavedVersion, setLastSavedVersion] = useState<number | null>(null);

  const loadDocumentAndLatestReport = useCallback(async (docId: number) => {
    try {
      let doc = await documentsApi.get(docId);
      if (doc.processing_status === 'pending' || doc.processing_status === 'processing') {
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 450));
          const st = await documentsApi.getStatus(docId);
          if (st.status === 'completed' || st.status === 'failed') {
            doc = await documentsApi.get(docId);
            break;
          }
        }
      }

      const [allReports, versions] = await Promise.all([
        plagiarismApi.listReports(),
        writingApi.listVersions(docId).catch(() => []),
      ]);

      let draftText = doc.extracted_text || '';
      if (versions.length > 0) {
        try {
          const latestVer = await writingApi.getVersion(docId, versions[0].id);
          draftText = latestVer.revised_text;
        } catch {
          // Fall back to extracted text
        }
      }

      setSelectedDoc(doc);
      setWorkingDraftText(draftText);
      const latest = allReports.find((r) => r.document_id === docId && r.processing_status === 'completed');
      setReport(latest || null);
      setActivePassage(null);
      setImprovement(null);
      setScanError(null);
      setLastSavedVersion(versions.length > 0 ? versions[0].version_number : null);
    } catch {
      toast.error('Failed to load document details');
    }
  }, []);

  useEffect(() => {
    let active = true;
    documentsApi
      .list({ per_page: 50 })
      .then(async (list) => {
        if (!active) return;
        setDocuments(list.documents);
        if (documentId) {
          await loadDocumentAndLatestReport(Number(documentId));
        } else if (list.documents.length > 0) {
          const firstReady = list.documents.find((d) => d.processing_status === 'completed') || list.documents[0];
          if (firstReady) await loadDocumentAndLatestReport(firstReady.id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [documentId, loadDocumentAndLatestReport]);

  const handleDocumentUploaded = async (doc: DocumentItem) => {
    setDocuments((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
    setSelectedDoc(doc);
    setWorkingDraftText(doc.extracted_text || '');
    setReport(null);
    setActivePassage(null);
    setImprovement(null);
    setLastSavedVersion(null);
  };

  const runPlagiarismAnalysis = async () => {
    if (!selectedDoc) return;
    setScanning(true);
    setScanError(null);
    setScanStage('validating');
    setScanProgress(10);

    try {
      const created = await plagiarismApi.analyze({
        document_id: selectedDoc.id,
        exclude_quotes: excludeQuotes,
        exclude_references: excludeReferences,
        exclude_common_phrases: excludeCommonPhrases,
      });

      for (let i = 0; i < 80; i++) {
        const st = await plagiarismApi.getStatus(created.id);
        setScanStage(st.stage || st.status);
        setScanProgress(st.progress || 25);

        if (st.status === 'completed') {
          const full = await plagiarismApi.getReport(created.id);
          setReport(full);
          toast.success(`Similarity analysis completed: ${full.similarity_score}%`);
          setScanning(false);
          return;
        }
        if (st.status === 'failed') {
          throw new Error(st.error || 'Plagiarism analysis failed on server');
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      throw new Error('Analysis timed out while waiting for server');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data?.detail ||
        (err as { message?: string })?.message ||
        'Plagiarism scan failed';
      setScanError(msg);
      toast.error(msg);
      setScanning(false);
    }
  };

  const handleInspectPassage = (passage: MatchedPassage) => {
    setActivePassage(passage);
    setImprovement(null);
    setEditedRewrite('');
  };

  const handleGenerateRewrite = async (modeOverride?: 'academic' | 'simple' | 'professional') => {
    if (!activePassage || !selectedDoc) return;
    const modeToUse = modeOverride || rewriteMode;
    setImproving(true);
    try {
      const res = await writingApi.improvePassage({
        document_id: selectedDoc.id,
        passage: activePassage.text,
        matching_passage: activePassage.matching_text,
        source_name: activePassage.source,
        mode: modeToUse,
        preserve_citations: true,
      });
      setImprovement(res);
      setEditedRewrite(res.suggested_rewrite);
    } catch {
      toast.error('Failed to generate passage improvement');
    } finally {
      setImproving(false);
    }
  };

  const handleAcceptRewrite = async () => {
    if (!selectedDoc || !activePassage || !editedRewrite.trim()) return;
    const baseText = workingDraftText || selectedDoc.extracted_text || '';
    if (!hasPassageInDraft(baseText, activePassage.text)) {
      toast.error('This passage was already modified in your latest draft. Open the Full Editor to edit further.');
      return;
    }
    setSavingRevision(true);
    try {
      const updatedText = replacePassageInDraft(baseText, activePassage.text, editedRewrite.trim());

      const saved = await writingApi.saveVersion(selectedDoc.id, {
        revised_text: updatedText,
        rewriting_mode: rewriteMode,
        changes_summary: `Replaced flagged passage (${activePassage.location || 'selection'}) in ${rewriteMode} mode`,
        is_autosaved: false,
      });
      setWorkingDraftText(updatedText);
      setLastSavedVersion(saved.version_number);
      toast.success(`Saved as Version v${saved.version_number} (original preserved)`);
      setActivePassage(null);
      setImprovement(null);
    } catch {
      toast.error('Failed to save revision');
    } finally {
      setSavingRevision(false);
    }
  };

  const handleDownloadReport = async (fmt: 'pdf' | 'txt' | 'json') => {
    if (!report) return;
    try {
      const res = await plagiarismApi.downloadReport(report.id, fmt);
      triggerBlobDownload(res.data, `${selectedDoc?.document_name || 'report'}_similarity.${fmt}`);
      toast.success(`Downloaded ${fmt.toUpperCase()} report`);
    } catch {
      toast.error('Report download failed');
    }
  };

  const highlightedDocument = useMemo(() => {
    const text = selectedDoc?.extracted_text || '';
    if (!text) return [];
    const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim());
    const passages = report?.matched_passages || [];

    return paragraphs.map((para, idx) => {
      const normPara = para.replace(/\s+/g, ' ').toLowerCase();
      const matching = passages.filter((m) => {
        if (!m.text) return false;
        const normM = m.text.replace(/\s+/g, ' ').toLowerCase();
        return normPara.includes(normM.slice(0, Math.min(60, normM.length))) || normM.includes(normPara.slice(0, Math.min(60, normPara.length)));
      });
      return { idx, para, matching };
    });
  }, [selectedDoc, report]);

  const matchBadgeStyle = (type: string) => {
    switch (type) {
      case 'exact_match':
        return 'border-l-4 border-rose-500 bg-rose-500/10 hover:bg-rose-500/15';
      case 'partial_match':
      case 'semantic_similarity':
        return 'border-l-4 border-orange-500 bg-orange-500/10 hover:bg-orange-500/15';
      case 'internal_repeat':
        return 'border-l-4 border-amber-500 bg-amber-500/10 hover:bg-amber-500/15';
      case 'cited_quotation':
        return 'border-l-4 border-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/15';
      default:
        return 'border-l-4 border-blue-400 bg-blue-500/10 hover:bg-blue-500/15';
    }
  };

  const comparedCorpusCount = report?.report_data?.stats?.corpus_documents_compared ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <FileSearch className="w-6 h-6 text-blue-400" />
            {t('checker.title')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Upload a document or pick one from your workspace to inspect passage-level matches and improve originality.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lastSavedVersion !== null && selectedDoc && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
              Latest Draft: v{lastSavedVersion}
            </span>
          )}
          {selectedDoc && (
            <Link to={`/assistant/${selectedDoc.id}`} className="btn-secondary !text-xs">
              <Sparkles className="w-4 h-4 text-purple-400" />
              Open Full Editor & Versions
            </Link>
          )}
        </div>
      </div>

      {/* Upload & Document Selector Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 glass-card space-y-4">
          <h2 className="text-sm font-semibold text-white">1. Upload or Select Document</h2>
          <DropzoneUploader onDocumentReady={handleDocumentUploaded} compact />

          {documents.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Or select from your uploaded documents:</label>
              <select
                value={selectedDoc?.id || ''}
                onChange={(e) => e.target.value && loadDocumentAndLatestReport(Number(e.target.value))}
                className="input-field"
              >
                <option value="">-- Choose a document --</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.document_name} ({d.file_type.toUpperCase()} · {d.word_count.toLocaleString()} words)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 glass-card flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white">2. Analysis Options</h2>
            <div className="space-y-2 text-xs text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeQuotes}
                  onChange={(e) => setExcludeQuotes(e.target.checked)}
                  className="accent-purple-600 rounded"
                />
                Exclude properly cited direct quotations
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeReferences}
                  onChange={(e) => setExcludeReferences(e.target.checked)}
                  className="accent-purple-600 rounded"
                />
                Exclude References / Bibliography section
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeCommonPhrases}
                  onChange={(e) => setExcludeCommonPhrases(e.target.checked)}
                  className="accent-purple-600 rounded"
                />
                Exclude common academic phrases
              </label>
            </div>
          </div>

          <button
            type="button"
            disabled={!selectedDoc || scanning || selectedDoc.processing_status !== 'completed'}
            onClick={runPlagiarismAnalysis}
            className="btn-primary w-full"
          >
            <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Analyzing Document...' : t('checker.runScan')}
          </button>
        </div>
      </div>

      {selectedDoc && (
        <ExtractionQualityBanner
          quality={selectedDoc.extraction_quality}
          warnings={selectedDoc.extraction_warnings || []}
          usedOcr={selectedDoc.used_ocr}
        />
      )}

      {/* Real-time 3D Scanning Progress */}
      {scanning && (
        <div className="glass-card space-y-3">
          <h3 className="text-sm font-semibold text-white">Analyzing Originality & Semantic Overlap</h3>
          <InteractiveScanning3D progress={scanProgress} stage={scanStage} />
        </div>
      )}

      {scanError && (
        <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
          Analysis failed: {scanError}
        </div>
      )}

      {/* Results Dashboard */}
      {report && !scanning && (
        <div className="space-y-6">
          <ModeHonestyBanner isDemo={report.is_demo} mode="plagiarism" customMessage={report.report_data.disclaimer} />

          {/* Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-card !p-4 space-y-1">
              <div className="text-xs text-slate-400">Overall Similarity</div>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className="text-3xl font-extrabold"
                  style={{ color: getSimilarityBand(report.similarity_score).color }}
                >
                  {report.similarity_score.toFixed(1)}%
                </span>
                <SimilarityBadge score={report.similarity_score} />
              </div>
              <p className="text-[11px] text-slate-500">Indicative band only — not a verdict of misconduct</p>
            </div>

            <div className="glass-card !p-4 space-y-1">
              <div className="text-xs text-slate-400">Matched Text %</div>
              <div className="text-3xl font-extrabold text-white">
                {(report.report_data.matched_text_percentage ?? report.similarity_score).toFixed(1)}%
              </div>
              <p className="text-[11px] text-slate-500">Deduplicated words overlapping across matches</p>
            </div>

            <div className="glass-card !p-4 space-y-1">
              <div className="text-xs text-slate-400">Matched Sources</div>
              <div className="text-3xl font-extrabold text-blue-400">{report.matched_sources.length}</div>
              <p className="text-[11px] text-slate-500">
                {report.is_demo
                  ? `Compared against ${comparedCorpusCount} private workspace doc(s)`
                  : 'External & corpus sources matched'}
              </p>
            </div>

            <div className="glass-card !p-4 space-y-1">
              <div className="text-xs text-slate-400">Flagged / Annotated Passages</div>
              <div className="text-3xl font-extrabold text-purple-400">{report.matched_passages.length}</div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadReport('pdf')}
                  className="text-[11px] text-blue-300 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadReport('txt')}
                  className="text-[11px] text-blue-300 hover:underline cursor-pointer"
                >
                  TXT
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadReport('json')}
                  className="text-[11px] text-blue-300 hover:underline cursor-pointer"
                >
                  JSON
                </button>
              </div>
            </div>
          </div>

          {/* Sources + Paragraph Breakdown Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 glass-card space-y-3">
              <h3 className="text-sm font-semibold text-white">Matched Sources</h3>
              {report.matched_sources.length === 0 ? (
                <p className="text-xs text-slate-400 py-4">
                  No external or cross-document sources matched.{' '}
                  {report.is_demo ? 'Upload multiple documents in your workspace to test cross-document comparison.' : ''}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {report.matched_sources.map((src, i) => (
                    <div key={i} className="p-3 rounded-xl bg-[#0a0f2c]/80 border border-slate-800 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">{src.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {src.matched_passages} passage(s) · {src.type}
                        </div>
                        {src.url && (
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:underline mt-0.5"
                          >
                            Source URL <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <span className="text-sm font-bold text-orange-300 shrink-0">
                        {src.similarity_contribution}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 glass-card space-y-3">
              <h3 className="text-sm font-semibold text-white">Paragraph-Level Similarity Breakdown</h3>
              {(report.report_data.paragraph_scores || []).length > 0 ? (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={(report.report_data.paragraph_scores || []).map((p) => ({
                        name: `P${p.paragraph_index}`,
                        similarity: p.similarity,
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0d1333',
                          border: '1px solid rgba(96,165,250,0.4)',
                          borderRadius: '10px',
                          color: '#f1f5f9',
                        }}
                      />
                      <Bar dataKey="similarity" fill="#3b82f6" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-8 text-center">No paragraph score breakdown available.</p>
              )}
            </div>
          </div>

          {/* Interactive Document Viewer + Side AI Improvement Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 glass-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Interactive Highlighted Manuscript</h3>
                <div className="flex flex-wrap gap-2 text-[10px]">
                  <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">Exact</span>
                  <span className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-300">Partial / Semantic</span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">Repeated</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Cited Quote</span>
                </div>
              </div>

              <div className="space-y-3 max-h-[580px] overflow-y-auto pr-2">
                {highlightedDocument.map(({ idx, para, matching }) => {
                  const topMatch = matching[0];
                  if (!topMatch) {
                    return (
                      <p key={idx} className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap px-3 py-2">
                        {para}
                      </p>
                    );
                  }
                  return (
                    <div
                      key={idx}
                      className={`w-full text-left p-3.5 rounded-xl transition ${matchBadgeStyle(topMatch.match_type)} ${
                        activePassage && matching.some((m) => m === activePassage) ? 'ring-2 ring-blue-400' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleInspectPassage(topMatch)}
                        className="w-full text-left cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px]">
                          <span className="font-semibold uppercase tracking-wide text-slate-200">
                            {topMatch.match_type.replace(/_/g, ' ')} · {topMatch.similarity}%
                          </span>
                          <span className="text-blue-300 font-medium">Click to inspect & improve →</span>
                        </div>
                        <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">{para}</p>
                      </button>

                      {matching.length > 1 && (
                        <div className="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-white/10">
                          {matching.map((m, mIdx) => (
                            <button
                              key={mIdx}
                              type="button"
                              onClick={() => handleInspectPassage(m)}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                activePassage === m
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-[#0a0f2c]/80 text-slate-300 hover:text-white'
                              }`}
                            >
                              Match #{mIdx + 1}: {m.similarity}% ({m.source?.slice(0, 24) || m.match_type})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Side Passage Inspector & Improvement Assistant */}
            <div className="lg:col-span-5 glass-card space-y-4 sticky top-20">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-purple-400" />
                  Passage Inspector & AI Rewrite
                </h3>
                {activePassage && (
                  <button
                    type="button"
                    onClick={() => setActivePassage(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {!activePassage ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400">
                    Click any highlighted paragraph in the document viewer — or pick a flagged passage below — to
                    inspect its source match and generate an original rewrite.
                  </p>
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {report.matched_passages.map((p, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleInspectPassage(p)}
                        className="w-full text-left p-3 rounded-xl bg-[#0a0f2c] border border-slate-800 hover:border-purple-400/50 transition cursor-pointer space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-orange-300 font-semibold capitalize">
                            {p.match_type.replace(/_/g, ' ')} ({p.similarity}%)
                          </span>
                          <span className="text-slate-400">{p.location}</span>
                        </div>
                        <p className="text-xs text-slate-200 line-clamp-2">{p.text}</p>
                        {p.source && <p className="text-[11px] text-blue-300 truncate">Source: {p.source}</p>}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-[#0a0f2c] border border-slate-800 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-400">Original Passage</div>
                    <p className="text-xs text-slate-200 leading-relaxed">{activePassage.text}</p>
                  </div>

                  {activePassage.matching_text && (
                    <div className="p-3 rounded-xl bg-rose-950/20 border border-rose-500/25 space-y-1.5">
                      <div className="text-[11px] font-semibold text-rose-300">
                        Potentially Matching Passage ({activePassage.similarity}%)
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">{activePassage.matching_text}</p>
                      <p className="text-[11px] text-slate-400">Source: {activePassage.source || 'Unattributed'}</p>
                    </div>
                  )}

                  {activePassage.recommended_action && (
                    <div className="text-xs text-blue-200 bg-blue-500/10 border border-blue-500/25 px-3 py-2 rounded-xl">
                      {activePassage.recommended_action}
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-300">Rewriting Mode</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['academic', 'simple', 'professional'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setRewriteMode(m)}
                          className={`py-1.5 px-2 rounded-lg text-xs font-semibold capitalize border cursor-pointer transition ${
                            rewriteMode === m
                              ? 'bg-purple-600/35 border-purple-400 text-white'
                              : 'bg-[#0a0f2c] border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={improving}
                      onClick={() => handleGenerateRewrite()}
                      className="btn-primary w-full !py-2 !text-xs"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {improving ? 'Generating Original Rewrite...' : 'Suggest Original Rewrite'}
                    </button>
                  </div>

                  {improvement && (
                    <div className="space-y-3 pt-2 border-t border-slate-800">
                      <p className="text-xs text-slate-300">{improvement.similarity_explanation}</p>

                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-emerald-300">
                          Suggested Rewrite (Editable — equations & citations preserved)
                        </label>
                        <textarea
                          rows={4}
                          value={editedRewrite}
                          onChange={(e) => setEditedRewrite(e.target.value)}
                          className="input-field text-xs leading-relaxed"
                        />
                      </div>

                      <div className="text-[11px] text-slate-400 space-y-1">
                        <p>
                          <span className="text-slate-200 font-semibold">Structure:</span>{' '}
                          {improvement.sentence_structure_notes}
                        </p>
                        <p>
                          <span className="text-slate-200 font-semibold">Citation Note:</span>{' '}
                          {improvement.citation_recommendation}
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={savingRevision}
                          onClick={handleAcceptRewrite}
                          className="btn-primary flex-1 !py-2 !text-xs"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {savingRevision ? 'Saving...' : 'Accept & Save Version'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setImprovement(null);
                            setEditedRewrite('');
                          }}
                          className="btn-secondary !py-2 !text-xs"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
