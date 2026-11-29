import { startTransition, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Camera,
  CreditCard,
  Download,
  Globe,
  KeyRound,
  Lock,
  ShieldAlert,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { setStoredToken, triggerBlobDownload, usersApi } from '../services/api';

export default function SettingsPage() {
  const { user, publicConfig, setUser } = useAuth();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'profile' | 'security' | 'preferences' | 'privacy' | 'subscription'>('profile');

  // Local edits fall back to live user values so external updates (e.g. sidebar language switch) reflect immediately
  const [editedFullName, setEditedFullName] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);

  // Preferences & Privacy
  const [editedLanguage, setEditedLanguage] = useState<string | null>(null);
  const [editedEmailPrefs, setEditedEmailPrefs] = useState<Record<string, boolean> | null>(null);
  const [editedAiConsent, setEditedAiConsent] = useState<boolean | null>(null);
  const [editedRetentionDays, setEditedRetentionDays] = useState<number | null>(null);

  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  if (!user) return null;

  const fullName = editedFullName ?? user.full_name;
  const setFullName = (val: string) => setEditedFullName(val);
  const language = editedLanguage ?? user.language;
  const setLanguage = (val: string) => setEditedLanguage(val);
  const emailPrefs = editedEmailPrefs ?? user.email_preferences ?? {
    analysis_complete: true,
    security_alerts: true,
    product_updates: false,
  };
  const setEmailPrefs = (val: Record<string, boolean>) => setEditedEmailPrefs(val);
  const aiConsent = editedAiConsent ?? user.ai_processing_consent ?? true;
  const setAiConsent = (val: boolean) => setEditedAiConsent(val);
  const retentionDays = editedRetentionDays ?? user.retention_days ?? 365;
  const setRetentionDays = (val: number) => setEditedRetentionDays(val);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await usersApi.updateProfile({ full_name: fullName.trim() });
      setUser(updated);
      setEditedFullName(null);
      toast.success('Profile updated');
    } catch {
      toast.error('Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const updated = await usersApi.uploadAvatar(file);
      setUser(updated);
      toast.success('Profile picture updated');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Avatar upload failed';
      toast.error(msg);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmNewPassword) {
      toast.error('New passwords do not match');
      return;
    }
    setChangingPw(true);
    try {
      await usersApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_new_password: confirmNewPassword,
      });
      toast.success('Password updated. Please sign in again.');
      setStoredToken(null);
      setUser(null);
      navigate('/login');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Password update failed';
      toast.error(msg);
    } finally {
      setChangingPw(false);
    }
  };

  const handleSavePreferences = async () => {
    try {
      const updated = await usersApi.updateProfile({
        language,
        email_preferences: emailPrefs,
      });
      setUser(updated);
      setEditedLanguage(null);
      setEditedEmailPrefs(null);
      i18n.changeLanguage(language);
      localStorage.setItem('sg_language', language);
      toast.success('Language & email preferences saved');
    } catch {
      toast.error('Failed to save preferences');
    }
  };

  const handleSavePrivacy = async () => {
    try {
      const updated = await usersApi.updateProfile({
        ai_processing_consent: aiConsent,
        retention_days: retentionDays,
      });
      setUser(updated);
      setEditedAiConsent(null);
      setEditedRetentionDays(null);
      toast.success('Privacy & retention settings saved');
    } catch {
      toast.error('Failed to save privacy settings');
    }
  };

  const handleDownloadPersonalData = async () => {
    try {
      const res = await usersApi.exportPersonalData();
      triggerBlobDownload(res.data, `scribeguard_personal_data_${user.id}.json`);
      toast.success('Personal data export downloaded');
    } catch {
      toast.error('Could not export personal data');
    }
  };

  const handleDeleteAccount = async () => {
    if (deletingAccount) return;
    if (deleteConfirm !== 'DELETE') {
      toast.error('Type DELETE to confirm permanent account deletion');
      return;
    }
    setDeletingAccount(true);
    try {
      await usersApi.deleteAccount();
      toast.success('Account permanently deleted');
      setStoredToken(null);
      navigate('/', { replace: true });
      startTransition(() => {
        setUser(null);
      });
    } catch {
      setDeletingAccount(false);
      toast.error('Failed to delete account');
    }
  };

  const tabs = [
    { id: 'profile', label: 'Profile', icon: UserIcon },
    { id: 'security', label: 'Password & Security', icon: KeyRound },
    { id: 'preferences', label: 'Language & Email', icon: Globe },
    { id: 'privacy', label: 'Privacy & Data', icon: Lock },
    { id: 'subscription', label: 'Plan & Usage', icon: CreditCard },
  ] as const;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">{t('settings.title')}</h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Manage personal details, security credentials, language (English / Hindi / Telugu), AI consent, and data controls.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                tab === t.id
                  ? 'bg-gradient-to-r from-purple-600/35 to-blue-600/30 border border-purple-400/40 text-white'
                  : 'bg-[#0b102c] border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 text-blue-400" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 glass-card space-y-4 text-center">
            <div className="relative w-24 h-24 mx-auto">
              {user.profile_image ? (
                <img
                  src={user.profile_image}
                  alt={user.full_name}
                  className="w-24 h-24 rounded-full object-cover border-2 border-purple-400/50"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-gradient-to-br from-purple-600 to-blue-500 flex items-center justify-center text-2xl font-extrabold text-white">
                  {user.full_name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <label className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-500 flex items-center justify-center cursor-pointer shadow-lg">
                <Camera className="w-4 h-4 text-white" />
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleAvatarUpload} className="hidden" />
              </label>
            </div>
            <div>
              <div className="font-bold text-white">{user.full_name}</div>
              <div className="text-xs text-slate-400">{user.email}</div>
            </div>
            <div className="text-xs space-y-1.5 text-left pt-3 border-t border-slate-800">
              <div className="flex justify-between">
                <span className="text-slate-400">User ID</span>
                <span className="font-mono text-white">#{user.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Account Status</span>
                <span className="text-emerald-400 font-semibold">{user.is_active ? 'Active' : 'Suspended'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Email Verification</span>
                <span className={user.is_verified ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'}>
                  {user.is_verified ? 'Verified' : 'Pending'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Member Since</span>
                <span className="text-slate-200">{new Date(user.created_at).toLocaleDateString()}</span>
              </div>
            </div>
            {!user.is_verified && (
              <Link to="/verify-email" className="btn-secondary w-full !text-xs">
                Verify Email Now
              </Link>
            )}
          </div>

          <form onSubmit={handleSaveProfile} className="lg:col-span-8 glass-card space-y-4">
            <h2 className="text-base font-bold text-white">Personal Information</h2>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Full Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="input-field"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Email Address</label>
              <input type="email" disabled value={user.email} className="input-field opacity-65 cursor-not-allowed" />
            </div>
            <button type="submit" disabled={savingProfile} className="btn-primary">
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </form>
        </div>
      )}

      {tab === 'security' && (
        <form onSubmit={handleChangePassword} className="glass-card max-w-xl space-y-4">
          <h2 className="text-base font-bold text-white">Change Account Password</h2>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input-field"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">New Password</label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="8+ chars, uppercase, lowercase, digit"
              className="input-field"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Confirm New Password</label>
            <input
              type="password"
              required
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="input-field"
            />
          </div>
          <button type="submit" disabled={changingPw} className="btn-primary">
            {changingPw ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      )}

      {tab === 'preferences' && (
        <div className="glass-card max-w-xl space-y-5">
          <h2 className="text-base font-bold text-white">Interface Language & Email Preferences</h2>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Interface Language</label>
            <select value={language} onChange={(e) => setLanguage(e.target.value)} className="input-field">
              <option value="en">English (EN)</option>
              <option value="hi">हिन्दी — Hindi (HI)</option>
              <option value="te">తెలుగు — Telugu (TE)</option>
            </select>
            <p className="text-[11px] text-slate-400">
              Document analysis preserves your manuscript&apos;s original language unless explicitly translated.
            </p>
          </div>
          <div className="space-y-2.5 text-xs text-slate-300">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(emailPrefs.analysis_complete)}
                onChange={(e) => setEmailPrefs({ ...emailPrefs, analysis_complete: e.target.checked })}
                className="accent-purple-600 rounded"
              />
              Notify me when long document similarity reports finish
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(emailPrefs.security_alerts)}
                onChange={(e) => setEmailPrefs({ ...emailPrefs, security_alerts: e.target.checked })}
                className="accent-purple-600 rounded"
              />
              Send security & password change alerts
            </label>
          </div>
          <button type="button" onClick={handleSavePreferences} className="btn-primary">
            Save Preferences
          </button>
        </div>
      )}

      {tab === 'privacy' && (
        <div className="space-y-6 max-w-2xl">
          <div className="glass-card space-y-4">
            <h2 className="text-base font-bold text-white">Privacy, AI Consent & Data Retention</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              ScribeGuard AI stores uploaded documents privately per user account and never uses academic manuscripts
              for AI model training without explicit opt-in consent.
            </p>
            <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={aiConsent}
                onChange={(e) => setAiConsent(e.target.checked)}
                className="mt-0.5 accent-purple-600 rounded"
              />
              <span>
                Allow configured external AI/plagiarism API providers to process submitted passages when enabled
                (disable to force strictly local processing).
              </span>
            </label>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Document Retention Window (days)</label>
              <input
                type="number"
                min={7}
                max={3650}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className="input-field !w-44"
              />
            </div>

            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={handleSavePrivacy} className="btn-primary !text-xs">
                Save Privacy Settings
              </button>
              <button type="button" onClick={handleDownloadPersonalData} className="btn-secondary !text-xs">
                <Download className="w-4 h-4" />
                Download My Personal Data (JSON)
              </button>
            </div>
          </div>

          <div className="glass-card border-rose-500/35 space-y-4">
            <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
              <ShieldAlert className="w-5 h-5" />
              Danger Zone · Delete Account
            </div>
            <p className="text-xs text-slate-300">
              Deleting your account permanently removes your profile, uploaded files, plagiarism reports, and saved revisions.
              Type <span className="font-mono text-white">DELETE</span> below to confirm.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder="Type DELETE"
                className="input-field sm:!w-48 text-xs"
              />
              <button
                type="button"
                disabled={deletingAccount}
                onClick={handleDeleteAccount}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                {deletingAccount ? 'Deleting Account...' : 'Delete Account Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'subscription' && (
        <div className="space-y-6">
          <div className="glass-card space-y-2">
            <div className="text-xs text-slate-400">Current Plan & Monthly Usage</div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-2xl font-extrabold text-white capitalize">{user.plan} Plan</div>
                <div className="text-xs text-slate-400">
                  {user.usage_count} of {user.plan_limits?.documents_per_month ?? 5} monthly documents used
                  {user.usage_reset_date && ` · Resets ${new Date(user.usage_reset_date).toLocaleDateString()}`}
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-blue-500/15 border border-blue-400/30 text-xs text-blue-200">
                Billing disabled — quota tracking active
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {Object.entries(
              publicConfig?.plans || {
                free: { documents_per_month: 5, max_words: 5000 },
                pro: { documents_per_month: 50, max_words: 50000 },
                research: { documents_per_month: 200, max_words: 200000 },
              },
            ).map(([planKey, limits]) => (
              <div
                key={planKey}
                className={`glass-card space-y-3 ${user.plan === planKey ? 'border-purple-400/60 ring-1 ring-purple-400/40' : ''}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-lg font-bold text-white capitalize">{planKey}</span>
                  {user.plan === planKey && (
                    <span className="px-2.5 py-0.5 rounded-full bg-purple-600/30 text-purple-200 text-[11px] font-semibold">
                      Current
                    </span>
                  )}
                </div>
                <ul className="text-xs text-slate-300 space-y-1.5">
                  <li>• {limits.documents_per_month} documents / month</li>
                  <li>• Up to {limits.max_words.toLocaleString()} words / document</li>
                  <li>• PDF, DOCX & TXT export + Version Control</li>
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
