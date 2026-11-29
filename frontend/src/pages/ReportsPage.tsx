import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  BarChart3,
  Download,
  ExternalLink,
  GitCompare,
  Search,
  Trash2,
} from 'lucide-react';
import { SimilarityBadge } from '../components/ui/Badges';
import { plagiarismApi, triggerBlobDownload } from '../services/api';
import type { PlagiarismReport } from '../types';

export default function ReportsPage() {
  const { t } = useTranslation();
  const [reports, setReports] = useState<PlagiarismReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'score_desc' | 'score_asc'>('date_desc');
  const [compareIds, setCompareIds] = useState<number[]>([]);

  useEffect(() => {
    let active = true;
    plagiarismApi
      .listReports({
        sort_by: sortBy,
        search: search.trim() || undefined,
      })
      .then((res) => {
        if (active) setReports(res);
      })
      .catch(() => {
        if (active) toast.error('Failed to load plagiarism reports');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sortBy, search]);

  const handleDownload = async (r: PlagiarismReport, fmt: 'pdf' | 'txt' | 'json') => {
    try {
      const res = await plagiarismApi.downloadReport(r.id, fmt);
      triggerBlobDownload(res.data, `${r.document_name || `report_${r.id}`}.${fmt}`);
    } catch {
      toast.error('Failed to download report');
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this analysis report?')) return;
    try {
      await plagiarismApi.deleteReport(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
      setCompareIds((prev) => prev.filter((cid) => cid !== id));
      toast.success('Report deleted');
    } catch {
      toast.error('Failed to delete report');
    }
  };

  const toggleCompare = (id: number) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const compared = compareIds
    .map((id) => reports.find((r) => r.id === id))
    .filter((x): x is PlagiarismReport => Boolean(x));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
          <BarChart3 className="w-6 h-6 text-blue-400" />
          {t('reports.title')}
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Inspect historical reports, compare two analyses side-by-side, download PDF summaries, or remove old records.
        </p>
      </div>

      {/* Filters */}
      <div className="glass-card !p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter reports by document name..."
            className="input-field !pl-10 !py-2 text-xs"
          />
        </div>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'date_desc' | 'date_asc' | 'score_desc' | 'score_asc')}
          className="input-field sm:!w-52 !py-2 text-xs"
        >
          <option value="date_desc">Newest First</option>
          <option value="date_asc">Oldest First</option>
          <option value="score_desc">Highest Similarity</option>
          <option value="score_asc">Lowest Similarity</option>
        </select>
      </div>

      {/* Side-by-Side Report Comparison */}
      {compared.length === 2 && (
        <div className="glass-card border-blue-400/40 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-blue-400" />
              Side-by-Side Report Comparison
            </h2>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Clear Comparison
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {compared.map((c) => (
              <div key={c.id} className="p-4 rounded-xl bg-[#0a0f2c] border border-slate-800 space-y-2 text-xs">
                <div className="font-bold text-sm text-white truncate">{c.document_name}</div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Similarity Score:</span>
                  <SimilarityBadge score={c.similarity_score} />
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Writing Quality Score:</span>
                  <span className="font-semibold text-blue-300">
                    {c.writing_quality_data?.overall_score ?? 'N/A'} / 100
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Matched Sources / Passages:</span>
                  <span className="text-white">
                    {c.matched_sources.length} sources · {c.matched_passages.length} passages
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Mode:</span>
                  <span className="text-slate-300">{c.is_demo ? 'Local Overlap (Demo)' : 'External API'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="spinner" />
        </div>
      ) : reports.length === 0 ? (
        <div className="glass-card text-center py-12 space-y-3">
          <p className="text-sm text-slate-300">No plagiarism reports recorded yet.</p>
          <Link to="/checker" className="btn-primary !text-xs">
            Analyze Your First Document
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((r) => (
            <div
              key={r.id}
              className="glass-card !p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-semibold text-sm text-white truncate">
                    {r.document_name || `Document #${r.document_id}`}
                  </span>
                  {r.processing_status === 'completed' ? (
                    <SimilarityBadge score={r.similarity_score} />
                  ) : (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase border ${
                        r.processing_status === 'failed'
                          ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                          : 'bg-blue-500/15 border-blue-500/30 text-blue-300'
                      }`}
                    >
                      {r.processing_status}
                    </span>
                  )}
                  {r.is_demo && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-300">
                      Local Mode
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                  <span>{r.matched_sources.length} matched source(s)</span>
                  <span>{r.matched_passages.length} flagged passage(s)</span>
                  {r.writing_quality_data && (
                    <span className="text-blue-300">
                      Writing Quality: {r.writing_quality_data.overall_score}/100
                    </span>
                  )}
                  <span>{new Date(r.created_at).toLocaleString()}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleCompare(r.id)}
                  className={`btn-secondary !py-1.5 !px-3 !text-xs ${
                    compareIds.includes(r.id) ? '!border-blue-400 !bg-blue-500/20' : ''
                  }`}
                >
                  <GitCompare className="w-3.5 h-3.5" />
                  {compareIds.includes(r.id) ? 'Selected' : 'Compare'}
                </button>
                <Link to={`/checker/${r.document_id}`} className="btn-secondary !py-1.5 !px-3 !text-xs">
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open
                </Link>
                <button
                  type="button"
                  onClick={() => handleDownload(r, 'pdf')}
                  className="btn-secondary !py-1.5 !px-2.5 !text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  title="Delete report"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
