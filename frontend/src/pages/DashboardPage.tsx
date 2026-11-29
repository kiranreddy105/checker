import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FileSearch,
  FileText,
  MailCheck,
  PenTool,
  Sparkles,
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
import { InteractiveDashboardOrb3D } from '../components/three/Lazy3D';
import { SimilarityBadge } from '../components/ui/Badges';
import { DropzoneUploader } from '../components/ui/DropzoneUploader';
import { useAuth } from '../context/AuthContext';
import { authApi, usersApi } from '../services/api';
import { getSimilarityBand } from '../utils/formatters';
import type { ActivityItem, DashboardData, DocumentItem } from '../types';

export default function DashboardPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [data, setData] = useState<DashboardData | null>(null);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([usersApi.getDashboard(), usersApi.getActivity()])
      .then(([dash, act]) => {
        if (!active) return;
        setData(dash);
        setActivities(act);
      })
      .catch(() => {
        if (active) toast.error('Failed to load dashboard data');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleUploaded = (doc: DocumentItem) => {
    navigate(`/checker/${doc.id}`);
  };

  const handleResendVerification = async () => {
    setResending(true);
    try {
      await authApi.resendVerification();
      toast.success('Verification email dispatched (check inbox or dev outbox)');
    } catch {
      toast.error('Could not dispatch verification email');
    } finally {
      setResending(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="spinner" />
      </div>
    );
  }

  const avgBand = getSimilarityBand(data.average_similarity);
  const quotaPct = Math.min(
    100,
    Math.round((data.usage_count / Math.max(data.plan_limits.documents_per_month, 1)) * 100),
  );

  const chartData = data.recent_reports
    .filter((r) => r.processing_status === 'completed')
    .slice(0, 6)
    .reverse()
    .map((r) => ({
      name: r.document_name.length > 14 ? `${r.document_name.slice(0, 12)}..` : r.document_name,
      similarity: r.similarity_score,
    }));

  return (
    <div className="space-y-6">
      {/* Header & Verification Prompt */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">{t('dashboard.title')}</h1>
          <p className="text-sm text-slate-400 mt-1">
            Welcome back, <span className="text-slate-200 font-semibold">{user?.full_name}</span> ·{' '}
            <span className="capitalize">{data.plan} Plan</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/humanizer" className="btn-secondary !py-2 !px-3.5 !text-xs">
            <Sparkles className="w-4 h-4 text-purple-400" />
            AI Humanizer
          </Link>
          <Link to="/assistant" className="btn-primary !py-2 !px-3.5 !text-xs">
            <PenTool className="w-4 h-4" />
            Editor & Citations
          </Link>
        </div>
      </div>

      {user && !user.is_verified && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-200">
          <div className="flex items-center gap-2">
            <MailCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Your email address is not verified yet. Verify your account to unlock full trust status.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={resending}
              className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
            >
              {resending ? 'Sending...' : 'Resend Token'}
            </button>
            <Link to="/verify-email" className="px-3 py-1 rounded-lg border border-blue-400/40 hover:bg-blue-500/20">
              Enter Token
            </Link>
          </div>
        </div>
      )}

      {/* 3D Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {[
          { label: t('dashboard.totalDocs'), value: data.total_documents, icon: FileText, color: 'text-blue-400' },
          {
            label: t('dashboard.wordsAnalyzed'),
            value: data.total_words_analyzed.toLocaleString(),
            icon: FileCheck2,
            color: 'text-purple-400',
          },
          { label: t('dashboard.totalChecks'), value: data.total_analyses, icon: FileSearch, color: 'text-cyan-400' },
          {
            label: t('dashboard.docsImproved'),
            value: data.documents_improved,
            icon: Sparkles,
            color: 'text-emerald-400',
          },
          {
            label: t('dashboard.remainingQuota'),
            value: `${data.remaining_documents} / ${data.plan_limits.documents_per_month}`,
            icon: CheckCircle2,
            color: 'text-amber-400',
          },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="glass-card card-3d !p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">{stat.label}</span>
                <Icon className={`w-4 h-4 ${stat.color}`} />
              </div>
              <div className="text-2xl font-extrabold text-white">{stat.value}</div>
            </div>
          );
        })}
      </div>

      {/* Middle Grid: 3D Similarity Orb + Chart + Quick Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 glass-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white text-sm">3D Similarity Index</h2>
            <SimilarityBadge score={data.average_similarity} />
          </div>
          <InteractiveDashboardOrb3D score={data.average_similarity} color={avgBand.color} />
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Monthly Document Quota</span>
              <span className="text-slate-200 font-semibold">{quotaPct}% used</span>
            </div>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-500 to-blue-400"
                style={{ width: `${quotaPct}%` }}
              />
            </div>
            {data.usage_reset_date && (
              <p className="text-[11px] text-slate-500">
                Resets: {new Date(data.usage_reset_date).toLocaleDateString()}
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 glass-card flex flex-col justify-between space-y-3">
          <div>
            <h2 className="font-semibold text-white text-sm">Recent Similarity Trend</h2>
            <p className="text-xs text-slate-400">Across your latest analyzed documents</p>
          </div>
          {chartData.length > 0 ? (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0d1333',
                      border: '1px solid rgba(124,58,237,0.4)',
                      borderRadius: '10px',
                      color: '#f1f5f9',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="similarity" fill="#7c3aed" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-52 flex items-center justify-center text-xs text-slate-500 text-center px-4">
              Run your first similarity check to visualize trends across manuscripts.
            </div>
          )}
        </div>

        <div className="lg:col-span-4 glass-card space-y-3">
          <div>
            <h2 className="font-semibold text-white text-sm">Quick Document Upload</h2>
            <p className="text-xs text-slate-400">Upload a paper to extract text & scan immediately</p>
          </div>
          <DropzoneUploader onDocumentReady={handleUploaded} compact />
        </div>
      </div>

      {/* Bottom Grid: Recent Docs, Recent Reports & Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Documents */}
        <div className="glass-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white text-sm">Recent Documents</h2>
            <Link to="/documents" className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {data.recent_documents.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No documents uploaded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recent_documents.map((doc) => (
                <Link
                  key={doc.id}
                  to={`/checker/${doc.id}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#0a0f2c]/80 border border-slate-800 hover:border-purple-500/40 transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">{doc.document_name}</div>
                    <div className="text-[11px] text-slate-400">
                      {doc.file_type.toUpperCase()} · {doc.word_count.toLocaleString()} words
                    </div>
                  </div>
                  <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded bg-slate-800 text-blue-300">
                    {doc.processing_status}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Latest Reports & Revisions */}
        <div className="glass-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white text-sm">Latest Similarity & Revisions</h2>
            <Link to="/reports" className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
              Reports <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {data.recent_reports.length === 0 && data.recent_revisions.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No analyses or revisions recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recent_reports.slice(0, 4).map((rep) => (
                <Link
                  key={`rep-${rep.id}`}
                  to={`/checker/${rep.document_id}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#0a0f2c]/80 border border-slate-800 hover:border-blue-500/40 transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">{rep.document_name}</div>
                    <div className="text-[11px] text-slate-400">
                      {rep.is_demo ? 'Local Overlap' : 'API Scan'} · {new Date(rep.created_at).toLocaleDateString()}
                    </div>
                  </div>
                  {rep.processing_status === 'completed' ? (
                    <SimilarityBadge score={rep.similarity_score} />
                  ) : (
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase ${
                        rep.processing_status === 'failed'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-blue-500/15 text-blue-300'
                      }`}
                    >
                      {rep.processing_status}
                    </span>
                  )}
                </Link>
              ))}
              {data.recent_revisions.slice(0, 2).map((rv) => (
                <Link
                  key={`rev-${rv.id}`}
                  to={`/assistant/${rv.document_id}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-purple-950/25 border border-purple-500/20 hover:border-purple-400/50 transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-purple-200 truncate">{rv.document_name}</div>
                    <div className="text-[11px] text-slate-400">
                      Saved v{rv.version_number} ({rv.rewriting_mode})
                    </div>
                  </div>
                  <span className="text-[11px] text-purple-300 font-semibold">Open Editor</span>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Personal Activity Timeline */}
        <div className="glass-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white text-sm flex items-center gap-2">
              <Activity className="w-4 h-4 text-purple-400" />
              Personal Activity History
            </h2>
          </div>
          {activities.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No recent activity.</p>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {activities.slice(0, 10).map((act) => (
                <div key={act.id} className="p-2.5 rounded-xl bg-[#0a0f2c]/70 border border-slate-800/80 text-xs">
                  <div className="font-medium text-slate-200">{act.description}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {act.type} · {new Date(act.timestamp).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
