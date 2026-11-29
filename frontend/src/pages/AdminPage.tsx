import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Activity,
  CheckCircle2,
  Database,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import { adminApi } from '../services/api';

interface AdminStats {
  total_users: number;
  active_users: number;
  total_documents: number;
  total_analyses: number;
  total_revisions: number;
  failed_analyses: number;
  failed_documents: number;
  external_plagiarism_api_calls: number;
  ai_writing_requests: number;
  total_storage_mb: number;
  system_health: { database: string; storage_writable: boolean; redis?: string };
  provider_status: {
    llm_configured: boolean;
    llm_model: string;
    plagiarism_api_configured: boolean;
    google_oauth_configured: boolean;
    smtp_configured: boolean;
    redis_configured?: boolean;
  };
}

interface AdminUserRow {
  id: number;
  full_name: string;
  email: string;
  role: string;
  plan: 'free' | 'pro' | 'research';
  is_active: boolean;
  is_verified: boolean;
  usage_count: number;
  effective_doc_limit: number;
}

interface AuditLogRow {
  id: number;
  admin_user_id: number;
  action: string;
  description: string;
  timestamp: string;
}

export default function AdminPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [editingLimitUserId, setEditingLimitUserId] = useState<number | null>(null);
  const [limitValue, setLimitValue] = useState<number>(5);
  const [resetUsageFlag, setResetUsageFlag] = useState(false);

  const refreshAdmin = useCallback(async (q: string) => {
    const [s, u, l] = await Promise.all([
      adminApi.getStats(),
      adminApi.listUsers({ per_page: 50, search: q.trim() || undefined }),
      adminApi.getAuditLogs(),
    ]);
    setStats(s);
    setUsers(u.users);
    setLogs(l);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      adminApi.getStats(),
      adminApi.listUsers({ per_page: 50, search: search.trim() || undefined }),
      adminApi.getAuditLogs(),
    ])
      .then(([s, u, l]) => {
        if (!active) return;
        setStats(s);
        setUsers(u.users);
        setLogs(l);
      })
      .catch(() => {
        if (active) toast.error('Failed to load admin console data');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search]);

  const handleToggleActive = async (u: AdminUserRow) => {
    try {
      if (u.is_active) {
        await adminApi.suspendUser(u.id);
        toast.success(`Suspended ${u.email}`);
      } else {
        await adminApi.activateUser(u.id);
        toast.success(`Activated ${u.email}`);
      }
      await refreshAdmin(search);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Action failed';
      toast.error(msg);
    }
  };

  const handlePlanChange = async (userId: number, plan: 'free' | 'pro' | 'research') => {
    try {
      await adminApi.updatePlan(userId, plan);
      toast.success('Updated user plan');
      await refreshAdmin(search);
    } catch {
      toast.error('Could not update plan');
    }
  };

  const saveCustomLimit = async (userId: number) => {
    if (Number.isNaN(limitValue) || limitValue < 0) {
      toast.error('Invalid limit');
      return;
    }
    try {
      await adminApi.updateLimits(userId, limitValue, resetUsageFlag);
      setEditingLimitUserId(null);
      setResetUsageFlag(false);
      toast.success('Updated usage limit');
      await refreshAdmin(search);
    } catch {
      toast.error('Failed to update limit');
    }
  };

  if (loading || !stats) {
    return (
      <div className="flex justify-center py-12">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
          <Shield className="w-6 h-6 text-amber-400" />
          Administrator Control Panel
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Monitor system health, aggregate usage, provider status, and user limits without exposing private manuscript contents.
        </p>
      </div>

      {/* System Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        {[
          { label: 'Total Users', val: stats.total_users },
          { label: 'Active Users', val: stats.active_users },
          { label: 'Documents', val: stats.total_documents },
          { label: 'Plagiarism Runs', val: stats.total_analyses },
          { label: 'AI Writing Ops', val: stats.ai_writing_requests },
          { label: 'Storage Used', val: `${stats.total_storage_mb} MB` },
        ].map((item) => (
          <div key={item.label} className="glass-card !p-4 space-y-1">
            <div className="text-[11px] text-slate-400">{item.label}</div>
            <div className="text-2xl font-extrabold text-white">{item.val}</div>
          </div>
        ))}
      </div>

      {/* Health & Provider Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400" />
            System Health & Failures
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#0a0f2c]">
              <div className="text-slate-400">Database</div>
              <div className="font-bold text-emerald-400 capitalize">{stats.system_health.database}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#0a0f2c]">
              <div className="text-slate-400">Storage</div>
              <div className="font-bold text-emerald-400">
                {stats.system_health.storage_writable ? 'Writable' : 'Read-Only'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#0a0f2c]">
              <div className="text-slate-400">Redis Queue</div>
              <div className="font-bold text-blue-300 capitalize">{stats.system_health.redis || 'unconfigured'}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#0a0f2c]">
              <div className="text-slate-400">Failures (Doc / Scan)</div>
              <div className="font-bold text-amber-300">
                {stats.failed_documents ?? 0} / {stats.failed_analyses}
              </div>
            </div>
          </div>
        </div>

        <div className="glass-card space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-400" />
            External Provider Integration Status
          </h2>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-[#0a0f2c] flex justify-between">
              <span className="text-slate-400">LLM API</span>
              <span className={stats.provider_status.llm_configured ? 'text-emerald-400' : 'text-amber-300'}>
                {stats.provider_status.llm_configured ? stats.provider_status.llm_model : 'Demo Fallback'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#0a0f2c] flex justify-between">
              <span className="text-slate-400">Plagiarism API</span>
              <span className={stats.provider_status.plagiarism_api_configured ? 'text-emerald-400' : 'text-amber-300'}>
                {stats.provider_status.plagiarism_api_configured ? 'Connected' : 'Local Corpus'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#0a0f2c] flex justify-between">
              <span className="text-slate-400">Google OAuth</span>
              <span className="text-slate-200">
                {stats.provider_status.google_oauth_configured ? 'Configured' : 'Disabled'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#0a0f2c] flex justify-between">
              <span className="text-slate-400">SMTP Mailer</span>
              <span className="text-slate-200">
                {stats.provider_status.smtp_configured ? 'Configured' : 'Dev Outbox'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* User Management */}
      <div className="glass-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-purple-400" />
            User Account Management
          </h2>
          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users..."
              className="input-field !pl-9 !py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3">User</th>
                <th className="py-2 px-3">Role</th>
                <th className="py-2 px-3">Plan</th>
                <th className="py-2 px-3">Usage / Limit</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-white">{u.full_name}</div>
                    <div className="text-[11px] text-slate-400">{u.email}</div>
                  </td>
                  <td className="py-3 px-3 uppercase font-mono text-slate-300">{u.role}</td>
                  <td className="py-3 px-3">
                    <select
                      value={u.plan}
                      onChange={(e) => handlePlanChange(u.id, e.target.value as 'free' | 'pro' | 'research')}
                      className="input-field !py-1 !px-2 !w-28 text-xs"
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                      <option value="research">Research</option>
                    </select>
                  </td>
                  <td className="py-3 px-3">
                    {editingLimitUserId === u.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={limitValue}
                          onChange={(e) => setLimitValue(Number(e.target.value))}
                          className="input-field !w-20 !py-1 !px-2 text-xs"
                        />
                        <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={resetUsageFlag}
                            onChange={(e) => setResetUsageFlag(e.target.checked)}
                            className="accent-purple-600"
                          />
                          Reset
                        </label>
                        <button
                          type="button"
                          onClick={() => saveCustomLimit(u.id)}
                          className="px-2 py-1 rounded bg-blue-600 text-white text-[11px] cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLimitUserId(null)}
                          className="text-slate-400 hover:text-white text-[11px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="font-mono text-slate-200">
                          {u.usage_count} / {u.effective_doc_limit}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLimitUserId(u.id);
                            setLimitValue(u.effective_doc_limit);
                            setResetUsageFlag(false);
                          }}
                          className="ml-2 text-blue-400 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold ${
                        u.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {u.is_active ? 'Active' : 'Suspended'}
                    </span>
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(u)}
                      className="btn-secondary !py-1 !px-2.5 !text-[11px]"
                    >
                      {u.is_active ? 'Suspend' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Audit Log */}
      <div className="glass-card space-y-3">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <Activity className="w-4 h-4 text-blue-400" />
          Administrative Audit Trail
        </h2>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">No administrative actions recorded yet.</p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1 text-xs">
            {logs.map((l) => (
              <div key={l.id} className="p-2.5 rounded-xl bg-[#0a0f2c] border border-slate-800 flex justify-between gap-4">
                <div>
                  <span className="font-mono text-amber-300 mr-2">{l.action}</span>
                  <span className="text-slate-200">{l.description}</span>
                </div>
                <span className="text-slate-500 shrink-0">{new Date(l.timestamp).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
