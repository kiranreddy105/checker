import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Bold,
  BookOpenCheck,
  Check,
  Download,
  Eye,
  GitCompare,
  Heading2,
  History,
  Italic,
  List,
  PenTool,
  PlusCircle,
  Quote,
  Redo2,
  RotateCcw,
  Save,
  SearchCheck,
  Sparkles,
  Undo2,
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
import { ModeHonestyBanner } from '../components/ui/Badges';
import {
  citationsApi,
  documentsApi,
  exportApi,
  plagiarismApi,
  triggerBlobDownload,
  writingApi,
} from '../services/api';
import { hasPassageInDraft, insertCitationInDraft, replacePassageInDraft } from '../utils/formatters';
import type {
  CitationConsistency,
  CitationSuggestion,
  DiffResponse,
  DocumentItem,
  DocumentVersionSummary,
  MatchedPassage,
  PlagiarismReport,
  WritingQuality,
} from '../types';

const WRITING_MODES = [
  { id: 'academic', label: 'Academic Mode' },
  { id: 'ieee', label: 'IEEE Research Paper' },
  { id: 'journal', label: 'Academic Journal' },
  { id: 'thesis', label: 'Thesis & Dissertation' },
  { id: 'technical', label: 'Technical Docs' },
  { id: 'natural', label: 'Natural Academic' },
  { id: 'professional', label: 'Professional' },
  { id: 'simple', label: 'Simple English' },
];

export default function WritingAssistantPage() {
  const { documentId } = useParams();
  const { t } = useTranslation();

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null);
  const [activeTab, setActiveTab] = useState<'editor' | 'quality' | 'citations'>('editor');

  // Editor & Undo/Redo state
  const [originalText, setOriginalText] = useState('');
  const [editorText, setEditorText] = useState('');
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [rewriteMode, setRewriteMode] = useState('ieee');
  const [rewriteScope, setRewriteScope] = useState<'document' | 'paragraph' | 'selection'>('document');
  const [rewriting, setRewriting] = useState(false);
  const [isDemoRewrite, setIsDemoRewrite] = useState<boolean | null>(null);
  const [previewFormatted, setPreviewFormatted] = useState(false);

  // Similarity integration inside Editor
  const [latestReport, setLatestReport] = useState<PlagiarismReport | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<MatchedPassage | null>(null);

  // Versions & Diffs
  const [versions, setVersions] = useState<DocumentVersionSummary[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<number | undefined>(undefined);
  const [compareFromId, setCompareFromId] = useState<string>('original');
  const [diffResult, setDiffResult] = useState<DiffResponse | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [includeSummary, setIncludeSummary] = useState(true);

  // Quality Analysis state
  const [quality, setQuality] = useState<WritingQuality | null>(null);
  const [analyzingQuality, setAnalyzingQuality] = useState(false);

  // Citation Assistant state
  const [citationStyle, setCitationStyle] = useState<'ieee' | 'apa7' | 'mla' | 'chicago'>('ieee');
  const [citations, setCitations] = useState<CitationSuggestion[]>([]);
  const [consistency, setConsistency] = useState<CitationConsistency | null>(null);
  const [doiInput, setDoiInput] = useState('');
  const [doiResult, setDoiResult] = useState<{
    is_verified: boolean;
    formatted_citation?: string | null;
    error?: string;
  } | null>(null);
  const [loadingCitations, setLoadingCitations] = useState(false);

  // Manual Citation Formatter state
  const [fmtAuthor, setFmtAuthor] = useState('');
  const [fmtTitle, setFmtTitle] = useState('');
  const [fmtJournal, setFmtJournal] = useState('');
  const [fmtYear, setFmtYear] = useState('');
  const [fmtVolume, setFmtVolume] = useState('');
  const [fmtIssue, setFmtIssue] = useState('');
  const [fmtPages, setFmtPages] = useState('');
  const [fmtDoi, setFmtDoi] = useState('');
  const [formattedRef, setFormattedRef] = useState<string | null>(null);

  const autosaveTimerRef = useRef<number | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const latestEditorTextRef = useRef(editorText);
  const activeDocIdRef = useRef<number | null>(null);
  const versionSelectSeqRef = useRef(0);

  useEffect(() => {
    latestEditorTextRef.current = editorText;
    activeDocIdRef.current = selectedDoc?.id ?? null;
  }, [editorText, selectedDoc]);

  const clearAutosaveTimer = useCallback(() => {
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  const scheduleAutosave = useCallback(
    (targetDocId: number, textToSave: string) => {
      clearAutosaveTimer();
      if (!textToSave.trim()) return;
      autosaveTimerRef.current = window.setTimeout(async () => {
        autosaveTimerRef.current = null;
        if (activeDocIdRef.current !== targetDocId) return;
        setSaveStatus('saving');
        try {
          const saved = await writingApi.saveVersion(targetDocId, {
            revised_text: textToSave,
            rewriting_mode: 'manual',
            changes_summary: 'Autosaved editor draft',
            is_autosaved: true,
          });
          if (activeDocIdRef.current !== targetDocId) return;
          setSelectedVersionId(saved.id);
          const refreshed = await writingApi.listVersions(targetDocId);
          if (activeDocIdRef.current !== targetDocId) return;
          setVersions(refreshed);
          setSaveStatus('saved');
        } catch {
          if (activeDocIdRef.current === targetDocId) {
            setSaveStatus('unsaved');
          }
        }
      }, 1800);
    },
    [clearAutosaveTimer],
  );

  const loadWorkspaceForDoc = useCallback(async (docId: number) => {
    clearAutosaveTimer();
    versionSelectSeqRef.current += 1;

    try {
      const [doc, vers, cits, allReports] = await Promise.all([
        documentsApi.get(docId),
        writingApi.listVersions(docId),
        citationsApi.listForDocument(docId),
        plagiarismApi.listReports().catch(() => []),
      ]);
      const base = doc.extracted_text || '';
      let nextEditorText = base;
      let nextVersionId: number | undefined = undefined;
      if (vers.length > 0) {
        const latestDetail = await writingApi.getVersion(docId, vers[0].id);
        nextEditorText = latestDetail.revised_text;
        nextVersionId = vers[0].id;
      }

      const completedReport =
        allReports.find((r) => r.document_id === docId && r.processing_status === 'completed') || null;

      activeDocIdRef.current = doc.id;
      latestEditorTextRef.current = nextEditorText;
      setSelectedDoc(doc);
      setOriginalText(base);
      setVersions(vers);
      setCitations(cits);
      setLatestReport(completedReport);
      setSelectedMatch(null);
      setUndoStack([]);
      setRedoStack([]);
      setDiffResult(null);
      setShowDiff(false);
      setQuality(null);
      setConsistency(null);
      setDoiResult(null);
      setIsDemoRewrite(null);
      setEditorText(nextEditorText);
      setSelectedVersionId(nextVersionId);
      setSaveStatus('saved');
    } catch {
      toast.error('Failed to load document workspace');
    }
  }, [clearAutosaveTimer]);

  useEffect(() => {
    let active = true;
    documentsApi
      .list({ per_page: 40 })
      .then((res) => {
        if (!active) return;
        setDocuments(res.documents);
        if (documentId) {
          loadWorkspaceForDoc(Number(documentId));
        } else if (res.documents.length > 0) {
          const ready = res.documents.find((d) => d.processing_status === 'completed');
          if (ready) loadWorkspaceForDoc(ready.id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      activeDocIdRef.current = null;
      clearAutosaveTimer();
    };
  }, [documentId, loadWorkspaceForDoc, clearAutosaveTimer]);

  const updateEditorText = (next: string, pushHistory = true) => {
    const currentText = latestEditorTextRef.current;
    if (pushHistory && next !== currentText) {
      setUndoStack((prev) => [...prev.slice(-29), currentText]);
      setRedoStack([]);
    }
    latestEditorTextRef.current = next;
    setEditorText(next);
    setSaveStatus('unsaved');

    if (selectedDoc && next.trim()) {
      scheduleAutosave(selectedDoc.id, next);
    } else {
      clearAutosaveTimer();
    }
  };

  const applyFormatting = (prefix: string, suffix = '', placeholder = 'text') => {
    const el = editorRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = editorText.slice(start, end) || placeholder;
    const next = editorText.slice(0, start) + prefix + selected + suffix + editorText.slice(end);
    updateEditorText(next, true);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    clearAutosaveTimer();
    const prev = undoStack[undoStack.length - 1];
    const currentText = latestEditorTextRef.current;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, currentText]);
    latestEditorTextRef.current = prev;
    setEditorText(prev);
    setSaveStatus('unsaved');
    if (selectedDoc && prev.trim()) {
      scheduleAutosave(selectedDoc.id, prev);
    }
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    clearAutosaveTimer();
    const next = redoStack[redoStack.length - 1];
    const currentText = latestEditorTextRef.current;
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, currentText]);
    latestEditorTextRef.current = next;
    setEditorText(next);
    setSaveStatus('unsaved');
    if (selectedDoc && next.trim()) {
      scheduleAutosave(selectedDoc.id, next);
    }
  };

  const handleSaveManualVersion = async () => {
    if (!selectedDoc || !editorText.trim()) return;
    clearAutosaveTimer();
    setSaveStatus('saving');
    try {
      const saved = await writingApi.saveVersion(selectedDoc.id, {
        revised_text: editorText,
        rewriting_mode: 'manual',
        changes_summary: 'Manual checkpoint saved from editor',
        is_autosaved: false,
      });
      setSelectedVersionId(saved.id);
      setVersions(await writingApi.listVersions(selectedDoc.id));
      setSaveStatus('saved');
      toast.success(`Saved checkpoint v${saved.version_number}`);
    } catch {
      setSaveStatus('unsaved');
      toast.error('Failed to save version');
    }
  };

  const getParagraphBounds = (text: string, cursorPos: number): { start: number; end: number; span: string } => {
    const before = text.lastIndexOf('\n\n', Math.max(0, cursorPos - 1));
    const start = before === -1 ? 0 : before + 2;
    const after = text.indexOf('\n\n', cursorPos);
    const end = after === -1 ? text.length : after;
    return { start, end, span: text.slice(start, end) };
  };

  const handleAiRewrite = async () => {
    if (!selectedDoc || !editorText.trim()) return;
    const targetDocId = selectedDoc.id;
    const hadUnsaved = saveStatus === 'unsaved';
    clearAutosaveTimer();
    setRewriting(true);
    try {
      if (rewriteScope === 'document') {
        const sourceDraft = latestEditorTextRef.current;
        const res = await writingApi.rewrite({
          document_id: targetDocId,
          text: sourceDraft,
          mode: rewriteMode,
        });
        clearAutosaveTimer();
        if (res.revised_text !== latestEditorTextRef.current) {
          setUndoStack((prev) => [...prev.slice(-29), latestEditorTextRef.current]);
          setRedoStack([]);
        }
        latestEditorTextRef.current = res.revised_text;
        setEditorText(res.revised_text);
        setIsDemoRewrite(Boolean(res.is_demo));
        setVersions(await writingApi.listVersions(targetDocId));
        setSelectedVersionId(res.id);
        setSaveStatus('saved');
        toast.success(`Created v${res.version_number} in ${rewriteMode} mode`);
      } else {
        const sourceDraft = latestEditorTextRef.current;
        const el = editorRef.current;
        const selStart = el?.selectionStart ?? 0;
        const selEnd = el?.selectionEnd ?? 0;
        let start = selStart;
        let end = selEnd;
        let span = sourceDraft.slice(selStart, selEnd);

        if (rewriteScope === 'paragraph' || !span.trim()) {
          const bounds = getParagraphBounds(sourceDraft, selStart);
          start = bounds.start;
          end = bounds.end;
          span = bounds.span;
        }

        if (!span.trim()) {
          toast.error('Select text or place cursor inside a paragraph first');
          setRewriting(false);
          if (hadUnsaved && sourceDraft.trim()) {
            scheduleAutosave(targetDocId, sourceDraft);
          }
          return;
        }

        const res = await writingApi.improvePassage({
          document_id: targetDocId,
          passage: span,
          mode: rewriteMode,
          preserve_citations: true,
        });

        clearAutosaveTimer();
        const updatedFull = sourceDraft.slice(0, start) + res.suggested_rewrite + sourceDraft.slice(end);
        const saved = await writingApi.saveVersion(targetDocId, {
          revised_text: updatedFull,
          rewriting_mode: rewriteMode,
          changes_summary: `Rewrote ${rewriteScope} in ${rewriteMode} mode`,
          is_autosaved: false,
        });
        if (updatedFull !== latestEditorTextRef.current) {
          setUndoStack((prev) => [...prev.slice(-29), latestEditorTextRef.current]);
          setRedoStack([]);
        }
        latestEditorTextRef.current = updatedFull;
        setEditorText(updatedFull);
        setIsDemoRewrite(Boolean(res.is_demo));
        setSelectedVersionId(saved.id);
        setVersions(await writingApi.listVersions(targetDocId));
        setSaveStatus('saved');
        toast.success(`Rewrote ${rewriteScope} & saved as v${saved.version_number}`);
      }
    } catch {
      toast.error('AI rewrite failed');
      if (hadUnsaved && latestEditorTextRef.current.trim()) {
        scheduleAutosave(targetDocId, latestEditorTextRef.current);
      }
    } finally {
      setRewriting(false);
    }
  };

  const handleRewriteMatchedPassage = async (match: MatchedPassage) => {
    if (!selectedDoc || !match.text) return;
    if (!hasPassageInDraft(latestEditorTextRef.current, match.text)) {
      toast.error('Original passage has already been modified in draft');
      return;
    }
    const targetDocId = selectedDoc.id;
    const hadUnsaved = saveStatus === 'unsaved';
    clearAutosaveTimer();
    setRewriting(true);
    try {
      const res = await writingApi.improvePassage({
        document_id: targetDocId,
        passage: match.text,
        matching_passage: match.matching_text,
        source_name: match.source,
        mode: rewriteMode,
        preserve_citations: true,
      });

      clearAutosaveTimer();
      const baseDraft = latestEditorTextRef.current;
      const next = replacePassageInDraft(baseDraft, match.text, res.suggested_rewrite);
      const saved = await writingApi.saveVersion(targetDocId, {
        revised_text: next,
        rewriting_mode: rewriteMode,
        changes_summary: `Improved flagged match (${match.location || 'passage'})`,
        is_autosaved: false,
      });
      if (next !== baseDraft) {
        setUndoStack((prev) => [...prev.slice(-29), baseDraft]);
        setRedoStack([]);
      }
      latestEditorTextRef.current = next;
      setEditorText(next);
      setIsDemoRewrite(Boolean(res.is_demo));
      setSelectedVersionId(saved.id);
      setVersions(await writingApi.listVersions(targetDocId));
      setSaveStatus('saved');
      setSelectedMatch(null);
      toast.success(`Replaced flagged passage & saved v${saved.version_number}`);
    } catch {
      toast.error('Could not improve flagged passage');
      if (hadUnsaved && latestEditorTextRef.current.trim()) {
        scheduleAutosave(targetDocId, latestEditorTextRef.current);
      }
    } finally {
      setRewriting(false);
    }
  };

  const handleSelectVersion = async (verId: number) => {
    if (!selectedDoc) return;
    const targetDocId = selectedDoc.id;
    const reqId = ++versionSelectSeqRef.current;
    const hadUnsaved = saveStatus === 'unsaved';
    clearAutosaveTimer();
    try {
      const det = await writingApi.getVersion(targetDocId, verId);
      if (reqId !== versionSelectSeqRef.current || activeDocIdRef.current !== targetDocId) return;
      const currentText = latestEditorTextRef.current;
      if (det.revised_text !== currentText) {
        setUndoStack((prev) => [...prev.slice(-29), currentText]);
        setRedoStack([]);
      }
      latestEditorTextRef.current = det.revised_text;
      setEditorText(det.revised_text);
      setSelectedVersionId(verId);
      setSaveStatus('saved');
    } catch {
      if (reqId === versionSelectSeqRef.current && activeDocIdRef.current === targetDocId) {
        toast.error('Could not load version');
        if (hadUnsaved && latestEditorTextRef.current.trim()) {
          scheduleAutosave(targetDocId, latestEditorTextRef.current);
        }
      }
    }
  };

  const handleRestoreVersion = async (verId: number) => {
    if (!selectedDoc) return;
    const targetDocId = selectedDoc.id;
    const hadUnsaved = saveStatus === 'unsaved';
    clearAutosaveTimer();
    try {
      const restored = await writingApi.restoreVersion(targetDocId, verId);
      const currentText = latestEditorTextRef.current;
      if (restored.revised_text !== currentText) {
        setUndoStack((prev) => [...prev.slice(-29), currentText]);
        setRedoStack([]);
      }
      latestEditorTextRef.current = restored.revised_text;
      setEditorText(restored.revised_text);
      setSelectedVersionId(restored.id);
      setVersions(await writingApi.listVersions(targetDocId));
      setSaveStatus('saved');
      toast.success(`Restored version as v${restored.version_number}`);
    } catch {
      toast.error('Could not restore version');
      if (hadUnsaved && latestEditorTextRef.current.trim()) {
        scheduleAutosave(targetDocId, latestEditorTextRef.current);
      }
    }
  };

  const handleLoadDiff = async () => {
    if (!selectedDoc || !selectedVersionId) {
      toast.error('Save or generate a revision first to compare');
      return;
    }
    try {
      const diff = await exportApi.getDiff(selectedDoc.id, {
        to_version_id: selectedVersionId,
        from_version_id: compareFromId === 'original' ? undefined : Number(compareFromId),
      });
      setDiffResult(diff);
      setShowDiff(true);
    } catch {
      toast.error('Could not compute version diff');
    }
  };

  const handleExport = async (fmt: 'pdf' | 'docx' | 'txt', exportOriginal = false) => {
    if (!selectedDoc) return;
    try {
      const res = await exportApi.downloadDocument(
        selectedDoc.id,
        fmt,
        exportOriginal ? undefined : selectedVersionId,
        includeSummary,
      );
      const base = selectedDoc.document_name.replace(/\.[^.]+$/, '');
      triggerBlobDownload(res.data, `${base}${exportOriginal ? '_original' : '_revised'}.${fmt}`);
      toast.success(`Exported ${fmt.toUpperCase()} document`);
    } catch {
      toast.error('Export failed');
    }
  };

  const runQualityAnalysis = async (textOverride?: string) => {
    const targetText = textOverride ?? editorText;
    if (!targetText.trim()) {
      toast.error('Enter or load document text first');
      return;
    }
    setAnalyzingQuality(true);
    try {
      const res = await writingApi.qualityAnalysis(targetText);
      setQuality(res);
    } catch {
      toast.error('Writing quality analysis failed');
    } finally {
      setAnalyzingQuality(false);
    }
  };

  const applyGrammarFix = async () => {
    if (!editorText.trim()) return;
    try {
      const res = await writingApi.grammarCheck(editorText);
      updateEditorText(res.corrected_text, true);
      toast.success('Applied grammar and spacing corrections');
      await runQualityAnalysis(res.corrected_text);
    } catch {
      toast.error('Grammar check failed');
    }
  };

  const runCitationScan = async () => {
    if (!selectedDoc) return;
    setLoadingCitations(true);
    try {
      const [sugg, cons] = await Promise.all([
        citationsApi.analyze(selectedDoc.id, citationStyle),
        citationsApi.checkConsistency(selectedDoc.id),
      ]);
      setCitations(sugg);
      setConsistency(cons);
      toast.success(`Found ${sugg.length} citation suggestion(s)`);
    } catch {
      toast.error('Citation analysis failed');
    } finally {
      setLoadingCitations(false);
    }
  };

  const insertIntoReferences = (entry: string) => {
    if (!entry.trim()) return;
    const hasRefHeading = /(^|\n)\s*(?:#{1,4}\s*)?(references|bibliography)\s*(\n|$)/i.test(editorText);
    const next = hasRefHeading
      ? `${editorText.trimEnd()}\n${entry.trim()}`
      : `${editorText.trimEnd()}\n\nReferences\n${entry.trim()}`;
    updateEditorText(next, true);
    toast.success('Added entry to References section in draft');
  };

  const handleCitationDecision = async (sugg: CitationSuggestion, status: 'accepted' | 'rejected') => {
    try {
      await citationsApi.updateStatus(sugg.id, status);
      setCitations((prev) => prev.map((c) => (c.id === sugg.id ? { ...c, status } : c)));
      if (status === 'accepted' && sugg.suggested_citation) {
        const result = insertCitationInDraft(latestEditorTextRef.current, sugg.passage, sugg.suggested_citation);
        if (result.inserted) {
          updateEditorText(result.updated, true);
          toast.success('Citation marker inserted into draft');
        } else {
          toast.success('Marked accepted (passage was already modified in draft)');
        }
      } else {
        toast.success('Citation suggestion dismissed');
      }
    } catch {
      toast.error('Failed to update citation status');
    }
  };

  const handleVerifyDoi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doiInput.trim()) return;
    try {
      const res = await citationsApi.verifyDoi(doiInput.trim(), citationStyle);
      setDoiResult(res);
    } catch {
      toast.error('DOI lookup failed');
    }
  };

  const handleFormatCitation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await citationsApi.formatCitation({
        style: citationStyle,
        author: fmtAuthor || undefined,
        title: fmtTitle || undefined,
        journal: fmtJournal || undefined,
        volume: fmtVolume || undefined,
        issue: fmtIssue || undefined,
        pages: fmtPages || undefined,
        year: fmtYear || undefined,
        doi: fmtDoi || undefined,
      });
      setFormattedRef(res.formatted_citation);
    } catch {
      toast.error('Could not format citation');
    }
  };

  const activeFlaggedPassages = (latestReport?.matched_passages || []).filter((p) => p.similarity > 0);

  return (
    <div className="space-y-6">
      {/* Header & Document Picker */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <PenTool className="w-6 h-6 text-purple-400" />
            {t('assistant.title')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">{t('assistant.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedDoc?.id || ''}
            onChange={(e) => e.target.value && loadWorkspaceForDoc(Number(e.target.value))}
            className="input-field !w-64 !py-2 text-xs"
          >
            <option value="">-- Select Document --</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.document_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'editor', label: 'Before & After Editor + Versions', icon: GitCompare },
          { id: 'quality', label: '8-Dimension Writing Quality', icon: SearchCheck },
          { id: 'citations', label: 'IEEE & Academic Citation Assistant', icon: BookOpenCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id as 'editor' | 'quality' | 'citations');
                if (tab.id === 'quality' && !quality && editorText.trim()) runQualityAnalysis();
                if (tab.id === 'citations' && selectedDoc && !consistency) {
                  citationsApi.checkConsistency(selectedDoc.id).then(setConsistency).catch(() => {});
                }
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                activeTab === tab.id
                  ? 'bg-gradient-to-r from-purple-600/35 to-blue-600/30 border border-purple-400/40 text-white'
                  : 'bg-[#0b102c] border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 text-blue-400" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BEFORE & AFTER EDITOR + VERSION CONTROL */}
      {activeTab === 'editor' && (
        <div className="space-y-5">
          {isDemoRewrite !== null && <ModeHonestyBanner isDemo={isDemoRewrite} mode="llm" />}

          {/* Toolbar */}
          <div className="glass-card !p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={rewriteMode}
                onChange={(e) => setRewriteMode(e.target.value)}
                className="input-field !w-44 !py-1.5 text-xs"
              >
                {WRITING_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                value={rewriteScope}
                onChange={(e) => setRewriteScope(e.target.value as 'document' | 'paragraph' | 'selection')}
                className="input-field !w-40 !py-1.5 text-xs"
                aria-label="Rewrite scope"
              >
                <option value="document">Entire Document</option>
                <option value="paragraph">Current Paragraph</option>
                <option value="selection">Selected Text</option>
              </select>
              <button
                type="button"
                disabled={!selectedDoc || rewriting}
                onClick={handleAiRewrite}
                className="btn-primary !py-1.5 !px-3 !text-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {rewriting
                  ? 'Rewriting...'
                  : rewriteScope === 'document'
                  ? 'AI Rewrite Document'
                  : `AI Rewrite ${rewriteScope === 'paragraph' ? 'Paragraph' : 'Selection'}`}
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="btn-secondary !py-1.5 !px-2.5 !text-xs"
                title="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="btn-secondary !py-1.5 !px-2.5 !text-xs"
                title="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleSaveManualVersion}
                disabled={!selectedDoc}
                className="btn-secondary !py-1.5 !px-3 !text-xs"
              >
                <Save className="w-3.5 h-3.5 text-emerald-400" />
                Save Checkpoint
              </button>
              <button
                type="button"
                onClick={handleLoadDiff}
                disabled={!selectedDoc || !selectedVersionId}
                className="btn-secondary !py-1.5 !px-3 !text-xs"
              >
                <GitCompare className="w-3.5 h-3.5 text-blue-400" />
                Highlight Diff
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span
                className={`font-medium ${
                  saveStatus === 'saved'
                    ? 'text-emerald-400'
                    : saveStatus === 'saving'
                    ? 'text-blue-300'
                    : 'text-amber-300'
                }`}
              >
                {saveStatus === 'saved' ? '✓ Saved' : saveStatus === 'saving' ? 'Autosaving...' : '● Unsaved'}
              </span>
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSummary}
                  onChange={(e) => setIncludeSummary(e.target.checked)}
                  className="accent-purple-600 rounded"
                />
                Include Summary
              </label>
              <div className="flex items-center gap-1">
                {(['pdf', 'docx', 'txt'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-label={`Export ${fmt.toUpperCase()}`}
                    disabled={!selectedDoc}
                    onClick={() => handleExport(fmt, false)}
                    className="px-2.5 py-1 rounded-lg bg-blue-600/20 border border-blue-400/30 text-blue-200 hover:bg-blue-600/35 uppercase font-semibold cursor-pointer disabled:opacity-40"
                  >
                    <Download className="w-3 h-3 inline mr-1" />
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Highlighted Word Diff Overlay */}
          {showDiff && diffResult && (
            <div className="glass-card space-y-3 border-purple-400/35">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white">
                  Comparing <span className="text-slate-300">{diffResult.from_label}</span> →{' '}
                  <span className="text-blue-300">{diffResult.to_label}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Inserted</span>
                  <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 line-through">Deleted</span>
                  <button type="button" onClick={() => setShowDiff(false)} className="text-slate-400 hover:text-white cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#070b1e] border border-slate-800 text-sm leading-relaxed max-h-64 overflow-y-auto whitespace-pre-wrap">
                {diffResult.word_diff.map((chunk, i) => {
                  if (chunk.type === 'insert') {
                    return (
                      <span key={i} className="bg-emerald-500/25 text-emerald-200 px-0.5 rounded">
                        {chunk.text}
                      </span>
                    );
                  }
                  if (chunk.type === 'delete') {
                    return (
                      <span key={i} className="bg-rose-500/25 text-rose-300 line-through px-0.5 rounded">
                        {chunk.text}
                      </span>
                    );
                  }
                  return <span key={i}>{chunk.text}</span>;
                })}
              </div>
            </div>
          )}

          {/* Side-by-Side Original vs Improved + Version History */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-5 glass-card space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Left · Original Document (Preserved)
                </span>
                {selectedDoc && (
                  <button
                    type="button"
                    onClick={() => handleExport('pdf', true)}
                    className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
                  >
                    Download Original PDF
                  </button>
                )}
              </div>
              <textarea
                readOnly
                rows={16}
                value={originalText}
                placeholder="Select an uploaded document to view preserved original text..."
                className="input-field text-sm leading-relaxed opacity-85 resize-y"
              />
            </div>

            <div className="xl:col-span-5 glass-card space-y-2.5 border-purple-500/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-purple-300">
                  Right · Improved Draft (Editable)
                </span>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => applyFormatting('## ', '', 'Section Heading')} title="Heading" className="p-1 rounded bg-slate-800/80 text-slate-300 hover:text-white cursor-pointer">
                    <Heading2 className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => applyFormatting('**', '**', 'bold')} title="Bold" className="p-1 rounded bg-slate-800/80 text-slate-300 hover:text-white cursor-pointer">
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => applyFormatting('*', '*', 'italic')} title="Italic" className="p-1 rounded bg-slate-800/80 text-slate-300 hover:text-white cursor-pointer">
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => applyFormatting('\n- ', '', 'List item')} title="List" className="p-1 rounded bg-slate-800/80 text-slate-300 hover:text-white cursor-pointer">
                    <List className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => applyFormatting('> ', '', 'Quotation')} title="Blockquote" className="p-1 rounded bg-slate-800/80 text-slate-300 hover:text-white cursor-pointer">
                    <Quote className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFormatted((v) => !v)}
                    className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1 ${
                      previewFormatted ? 'bg-blue-600 text-white' : 'bg-slate-800/80 text-slate-300'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    {previewFormatted ? 'Edit' : 'Preview'}
                  </button>
                  <span className="text-xs text-slate-400 ml-1">
                    {editorText.trim() ? editorText.trim().split(/\s+/).length : 0}w
                  </span>
                </div>
              </div>

              {previewFormatted ? (
                <div className="input-field min-h-[380px] max-h-[460px] overflow-y-auto space-y-3 text-sm leading-relaxed">
                  {editorText.split(/\n\s*\n/).map((blk, i) => {
                    const trimmed = blk.trim();
                    if (!trimmed) return null;
                    if (trimmed.startsWith('#')) {
                      return (
                        <h3 key={i} className="text-base font-bold text-blue-200">
                          {trimmed.replace(/^#+\s*/, '')}
                        </h3>
                      );
                    }
                    const isFlagged = activeFlaggedPassages.some((m) => trimmed.includes(m.text.slice(0, 50)));
                    return (
                      <p
                        key={i}
                        className={`whitespace-pre-wrap rounded-lg px-2 py-1 ${
                          isFlagged ? 'bg-amber-500/15 border-l-2 border-amber-400' : ''
                        }`}
                      >
                        {trimmed}
                      </p>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  ref={editorRef}
                  rows={16}
                  value={editorText}
                  onChange={(e) => updateEditorText(e.target.value)}
                  placeholder="Edit your improved draft here, apply AI rewrites, or accept citation suggestions..."
                  className="input-field text-sm leading-relaxed resize-y"
                />
              )}
            </div>

            {/* Version History & Flagged Similarity Passages */}
            <div className="xl:col-span-2 space-y-4">
              <div className="glass-card !p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                  <History className="w-4 h-4 text-blue-400" />
                  Versions ({versions.length})
                </h3>
                <div className="space-y-1.5 text-[11px]">
                  <label className="text-slate-400">Compare against:</label>
                  <select
                    value={compareFromId}
                    onChange={(e) => setCompareFromId(e.target.value)}
                    className="input-field !py-1 text-[11px]"
                  >
                    <option value="original">Original Document</option>
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version_number} ({v.rewriting_mode})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {versions.length === 0 ? (
                    <p className="text-[11px] text-slate-500">No revisions saved yet.</p>
                  ) : (
                    versions.map((v) => (
                      <div
                        key={v.id}
                        className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                          selectedVersionId === v.id
                            ? 'bg-purple-600/20 border-purple-400/50'
                            : 'bg-[#0a0f2c] border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectVersion(v.id)}
                          className="font-bold text-white hover:text-blue-300 cursor-pointer text-left"
                        >
                          v{v.version_number} · {v.rewriting_mode}
                        </button>
                        <div className="text-[10px] text-slate-400">
                          {v.word_count} words · {new Date(v.created_at).toLocaleTimeString()}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRestoreVersion(v.id)}
                          className="inline-flex items-center gap-1 text-[10px] text-blue-300 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Restore
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {activeFlaggedPassages.length > 0 && (
                <div className="glass-card !p-4 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Similarity Matches ({activeFlaggedPassages.length})
                  </div>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {activeFlaggedPassages.slice(0, 6).map((m, i) => (
                      <div key={i} className="p-2 rounded-lg bg-[#0a0f2c] border border-amber-500/20 text-[11px] space-y-1">
                        <div className="flex justify-between text-amber-300 font-semibold">
                          <span>{m.similarity}%</span>
                          <span>{m.location}</span>
                        </div>
                        <p className="text-slate-300 line-clamp-2">{m.text}</p>
                        <button
                          type="button"
                          onClick={() => setSelectedMatch(m)}
                          className="text-blue-400 hover:underline cursor-pointer"
                        >
                          Inspect & Rewrite →
                        </button>
                      </div>
                    ))}
                  </div>
                  {selectedMatch && (
                    <div className="p-2.5 rounded-xl bg-purple-950/30 border border-purple-400/30 space-y-2 text-[11px]">
                      <div className="font-semibold text-white">Selected Match ({selectedMatch.similarity}%)</div>
                      <p className="text-slate-300">{selectedMatch.recommended_action}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={rewriting}
                          onClick={() => handleRewriteMatchedPassage(selectedMatch)}
                          className="btn-primary !py-1 !px-2.5 !text-[11px]"
                        >
                          Rewrite & Replace
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedMatch(null)}
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          Close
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

      {/* TAB 2: 8-DIMENSION WRITING QUALITY SCORE */}
      {activeTab === 'quality' && (
        <div className="space-y-6">
          <div className="glass-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-white">Independent 8-Dimension Writing Quality Assessment</h2>
              <p className="text-xs text-slate-400">
                Measures grammar, readability, clarity, vocabulary, flow, repetition, tone, and structure — kept strictly separate from plagiarism similarity %.
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => runQualityAnalysis()} disabled={analyzingQuality} className="btn-primary !text-xs">
                {analyzingQuality ? 'Analyzing...' : 'Evaluate Draft Quality'}
              </button>
              <button type="button" onClick={applyGrammarFix} className="btn-secondary !text-xs">
                Fix Detected Grammar Issues
              </button>
            </div>
          </div>

          {quality && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-4 glass-card flex flex-col justify-between space-y-4">
                  <div>
                    <div className="text-xs text-slate-400">Composite Writing Quality Score</div>
                    <div className="text-5xl font-black gradient-text mt-1">{quality.overall_score}/100</div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-[#0a0f2c]">
                      <div className="text-slate-400">Grammar Issues</div>
                      <div className="text-lg font-bold text-amber-300">{quality.grammar_issue_count}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0a0f2c]">
                      <div className="text-slate-400">Repeated Phrases</div>
                      <div className="text-lg font-bold text-purple-300">{quality.repeated_phrase_count}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0a0f2c]">
                      <div className="text-slate-400">Avg Sentence Len</div>
                      <div className="text-lg font-bold text-white">{quality.avg_sentence_length}w</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0a0f2c]">
                      <div className="text-slate-400">Passive Voice</div>
                      <div className="text-lg font-bold text-blue-300">{quality.passive_voice_percentage}%</div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-8 glass-card space-y-3">
                  <h3 className="text-sm font-semibold text-white">8-Metric Breakdown</h3>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          { metric: 'Grammar', score: quality.grammar_score },
                          { metric: 'Readability', score: quality.readability_score },
                          { metric: 'Clarity', score: quality.clarity_score },
                          { metric: 'Vocabulary', score: quality.vocabulary_score },
                          { metric: 'Flow', score: quality.paragraph_flow_score },
                          { metric: 'Repetition', score: quality.repetition_score },
                          { metric: 'Tone', score: quality.academic_tone_score },
                          { metric: 'Structure', score: quality.structural_consistency_score },
                        ]}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="metric" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0d1333',
                            border: '1px solid rgba(124,58,237,0.4)',
                            borderRadius: '10px',
                            color: '#f1f5f9',
                          }}
                        />
                        <Bar dataKey="score" fill="#60a5fa" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="glass-card space-y-3">
                  <h3 className="text-sm font-semibold text-white">Suggestions & Repeated Phrases</h3>
                  <ul className="space-y-2 text-xs text-slate-300 list-disc pl-4">
                    {quality.suggestions.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                  {quality.repeated_phrases.length > 0 && (
                    <div className="pt-3 border-t border-slate-800 space-y-1.5">
                      <div className="text-xs font-semibold text-purple-300">Repeated Multi-Word Phrases:</div>
                      <div className="flex flex-wrap gap-2">
                        {quality.repeated_phrases.map((rp) => (
                          <span key={rp.phrase} className="px-2.5 py-1 rounded-lg bg-purple-500/15 border border-purple-500/30 text-xs">
                            “{rp.phrase}” ×{rp.count}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="glass-card space-y-2.5">
                  <h3 className="text-sm font-semibold text-white">How Each Score Is Calculated</h3>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1 text-xs">
                    {Object.entries(quality.metric_explanations).map(([k, desc]) => (
                      <div key={k} className="p-2.5 rounded-xl bg-[#0a0f2c]/80 border border-slate-800">
                        <div className="font-semibold text-blue-300 capitalize">{k.replace(/_/g, ' ')}</div>
                        <div className="text-slate-400 mt-0.5">{desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: INTELLIGENT CITATION ASSISTANT */}
      {activeTab === 'citations' && (
        <div className="space-y-6">
          <div className="glass-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-white">Intelligent IEEE & Academic Citation Assistant</h2>
              <p className="text-xs text-slate-400">
                Detects uncited statements, verifies in-text vs bibliography consistency, formats references, and checks real DOIs via Crossref — never inventing references.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={citationStyle}
                onChange={(e) => setCitationStyle(e.target.value as 'ieee' | 'apa7' | 'mla' | 'chicago')}
                className="input-field !w-36 !py-2 text-xs"
              >
                <option value="ieee">IEEE</option>
                <option value="apa7">APA 7th</option>
                <option value="mla">MLA</option>
                <option value="chicago">Chicago</option>
              </select>
              <button
                type="button"
                disabled={!selectedDoc || loadingCitations}
                onClick={runCitationScan}
                className="btn-primary !text-xs"
              >
                <BookOpenCheck className="w-4 h-4" />
                {loadingCitations ? 'Scanning...' : 'Scan Citations'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Uncited Passage Suggestions */}
            <div className="lg:col-span-7 glass-card space-y-4">
              <h3 className="text-sm font-semibold text-white">
                Passages Potentially Needing Citations ({citations.length})
              </h3>
              {citations.length === 0 ? (
                <p className="text-xs text-slate-400 py-6">
                  Run “Scan Citations” to inspect your document for unattributed research claims or statistics.
                </p>
              ) : (
                <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                  {citations.map((c) => (
                    <div key={c.id} className="p-3.5 rounded-xl bg-[#0a0f2c] border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="uppercase font-semibold text-blue-300">{c.citation_style}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            c.status === 'accepted'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : c.status === 'rejected'
                              ? 'bg-slate-700 text-slate-400'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">{c.passage}</p>
                      {c.reason && <p className="text-[11px] text-amber-300">{c.reason}</p>}
                      {c.suggested_citation && (
                        <p className="text-[11px] font-mono text-slate-400">{c.suggested_citation}</p>
                      )}
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleCitationDecision(c, 'accepted')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/25 border border-emerald-500/35 text-emerald-200 text-xs font-semibold hover:bg-emerald-600/40 cursor-pointer flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept & Insert
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCitationDecision(c, 'rejected')}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs hover:bg-slate-700 cursor-pointer flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" /> Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Consistency Report, DOI Verifier & Reference Formatter */}
            <div className="lg:col-span-5 space-y-5">
              <div className="glass-card space-y-3">
                <h3 className="text-sm font-semibold text-white">Reference Consistency Audit</h3>
                {consistency ? (
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between p-2 rounded-lg bg-[#0a0f2c]">
                      <span className="text-slate-400">In-Text IEEE Citations</span>
                      <span className="text-white font-mono">
                        {consistency.in_text_citations.length > 0 ? consistency.in_text_citations.join(', ') : 'None'}
                      </span>
                    </div>
                    <div className="flex justify-between p-2 rounded-lg bg-[#0a0f2c]">
                      <span className="text-slate-400">Cited but Missing in Refs</span>
                      <span className={consistency.cited_but_not_in_references.length ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                        {consistency.cited_but_not_in_references.length > 0
                          ? consistency.cited_but_not_in_references.join(', ')
                          : 'None'}
                      </span>
                    </div>
                    <div className="flex justify-between p-2 rounded-lg bg-[#0a0f2c]">
                      <span className="text-slate-400">Listed but Never Cited</span>
                      <span className={consistency.in_references_but_not_cited.length ? 'text-amber-300 font-bold' : 'text-emerald-400'}>
                        {consistency.in_references_but_not_cited.length > 0
                          ? consistency.in_references_but_not_cited.join(', ')
                          : 'None'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 pt-1">{consistency.note}</p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Select a document and scan citations to check reference consistency.</p>
                )}
              </div>

              <form onSubmit={handleVerifyDoi} className="glass-card space-y-3">
                <h3 className="text-sm font-semibold text-white">DOI Metadata Verifier (Crossref)</h3>
                <p className="text-[11px] text-slate-400">
                  Verify publication metadata from a real DOI and format in {citationStyle.toUpperCase()}.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={doiInput}
                    onChange={(e) => setDoiInput(e.target.value)}
                    placeholder="e.g. 10.1109/5.771073"
                    className="input-field text-xs"
                  />
                  <button type="submit" className="btn-primary !py-2 !px-3 !text-xs shrink-0">
                    Verify
                  </button>
                </div>
                {doiResult && (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-2 ${
                      doiResult.is_verified
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    <div className="font-semibold">
                      {doiResult.is_verified ? 'Verified via Crossref:' : 'Unverified:'}
                    </div>
                    <p className="font-mono text-[11px] break-all">
                      {doiResult.formatted_citation || doiResult.error}
                    </p>
                    {doiResult.is_verified && doiResult.formatted_citation && (
                      <button
                        type="button"
                        onClick={() => insertIntoReferences(doiResult.formatted_citation!)}
                        className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:underline cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5" /> Insert into References
                      </button>
                    )}
                  </div>
                )}
              </form>

              <form onSubmit={handleFormatCitation} className="glass-card space-y-3">
                <h3 className="text-sm font-semibold text-white">Citation Formatter ({citationStyle.toUpperCase()})</h3>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <input value={fmtAuthor} onChange={(e) => setFmtAuthor(e.target.value)} placeholder="Author(s)" className="input-field !py-1.5 text-xs" />
                  <input value={fmtYear} onChange={(e) => setFmtYear(e.target.value)} placeholder="Year" className="input-field !py-1.5 text-xs" />
                  <input value={fmtTitle} onChange={(e) => setFmtTitle(e.target.value)} placeholder="Paper / Book Title" className="input-field !py-1.5 text-xs col-span-2" />
                  <input value={fmtJournal} onChange={(e) => setFmtJournal(e.target.value)} placeholder="Journal / Conference" className="input-field !py-1.5 text-xs col-span-2" />
                  <input value={fmtVolume} onChange={(e) => setFmtVolume(e.target.value)} placeholder="Vol." className="input-field !py-1.5 text-xs" />
                  <input value={fmtIssue} onChange={(e) => setFmtIssue(e.target.value)} placeholder="No." className="input-field !py-1.5 text-xs" />
                  <input value={fmtPages} onChange={(e) => setFmtPages(e.target.value)} placeholder="Pages" className="input-field !py-1.5 text-xs" />
                  <input value={fmtDoi} onChange={(e) => setFmtDoi(e.target.value)} placeholder="DOI (optional)" className="input-field !py-1.5 text-xs" />
                </div>
                <button type="submit" className="btn-secondary w-full !py-2 !text-xs">
                  Format Reference Entry
                </button>
                {formattedRef && (
                  <div className="p-3 rounded-xl bg-[#0a0f2c] border border-slate-800 space-y-2 text-xs">
                    <p className="font-mono text-[11px] text-slate-200 break-words">{formattedRef}</p>
                    <button
                      type="button"
                      onClick={() => insertIntoReferences(formattedRef)}
                      className="inline-flex items-center gap-1 text-[11px] text-blue-300 hover:underline cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" /> Insert into References
                    </button>
                  </div>
                )}
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
