import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BarChart3,
  FileSearch,
  FileText,
  FolderOpen,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PenTool,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usersApi } from '../services/api';

export function DashboardLayout() {
  const { user, publicConfig, logout, setUser } = useAuth();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { to: '/dashboard', label: t('nav.dashboard'), icon: LayoutDashboard },
    { to: '/checker', label: t('nav.checker'), icon: FileSearch },
    { to: '/humanizer', label: t('nav.humanizer'), icon: Sparkles },
    { to: '/assistant', label: t('nav.assistant'), icon: PenTool },
    { to: '/documents', label: t('nav.documents'), icon: FolderOpen },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3 },
    { to: '/settings', label: t('nav.settings'), icon: Settings },
  ];

  const handleLanguageChange = async (lang: 'en' | 'hi' | 'te') => {
    i18n.changeLanguage(lang);
    localStorage.setItem('sg_language', lang);
    try {
      const updated = await usersApi.updateProfile({ language: lang });
      setUser(updated);
    } catch {
      // Keep UI language change even if offline
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-4">
      <div className="space-y-6">
        {/* Brand */}
        <Link to="/dashboard" className="flex items-center gap-2.5 px-2" onClick={() => setMobileOpen(false)}>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-600 to-blue-500 flex items-center justify-center shadow-lg shadow-purple-500/25">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-base tracking-tight text-white leading-tight">
              ScribeGuard <span className="text-blue-400">AI</span>
            </div>
            <div className="text-[10px] text-slate-400 tracking-wide">Write Original. Verify Confidently.</div>
          </div>
        </Link>

        {/* Nav Links */}
        <nav className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-purple-600/35 to-blue-600/25 text-white border border-purple-400/35 shadow-sm'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}

          {user?.role === 'admin' && (
            <NavLink
              to="/admin"
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-gradient-to-r from-amber-500/25 to-purple-600/25 text-amber-200 border border-amber-400/35'
                    : 'text-amber-300/90 hover:bg-amber-500/10'
                }`
              }
            >
              <Shield className="w-4 h-4 shrink-0" />
              <span>{t('nav.admin')}</span>
            </NavLink>
          )}
        </nav>
      </div>

      {/* Bottom Status + User Card */}
      <div className="space-y-3 pt-4 border-t border-slate-800/80">
        {publicConfig?.demo_mode && (
          <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-snug">
            <span className="font-semibold">Local / Demo Mode:</span> External plagiarism API unconfigured.
          </div>
        )}

        <div className="flex items-center justify-between px-2 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-purple-400" />
            Lang
          </span>
          <div className="flex gap-1">
            {(['en', 'hi', 'te'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => handleLanguageChange(code)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase cursor-pointer transition ${
                  i18n.language.startsWith(code)
                    ? 'bg-purple-600 text-white'
                    : 'bg-slate-800/70 text-slate-400 hover:text-white'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        {/* User Profile Pill */}
        <div className="p-2.5 rounded-xl bg-[#0b102c] border border-purple-500/20 flex items-center justify-between gap-2">
          <Link
            to="/settings"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 min-w-0"
          >
            {user?.profile_image ? (
              <img
                src={user.profile_image}
                alt={user.full_name}
                className="w-8 h-8 rounded-full object-cover border border-purple-400/40 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-600 to-blue-500 flex items-center justify-center text-xs font-bold text-white shrink-0">
                {user?.full_name?.slice(0, 2).toUpperCase() || 'SG'}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{user?.full_name}</div>
              <div className="text-[10px] text-slate-400 capitalize truncate">
                {user?.plan} Plan · {user?.is_verified ? 'Verified' : 'Unverified'}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            title={t('nav.logout')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#070b1e] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-purple-500/20 bg-[#090e27]/90 backdrop-blur-xl sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-68 max-w-[82vw] bg-[#090e27] border-r border-purple-500/30 h-full">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-400 hover:text-white"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-purple-500/15 bg-[#090e27]/75 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-white/5"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Private Encrypted Academic Workspace</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link to="/checker" className="btn-primary !py-1.5 !px-3.5 !text-xs">
              <FileText className="w-3.5 h-3.5" />
              New Analysis
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
