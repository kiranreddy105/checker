import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { authApi } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const { refreshUser } = useAuth();
  const initialUrlToken = params.get('token') || '';
  const [token, setToken] = useState(initialUrlToken);
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(Boolean(initialUrlToken));

  const submitToken = useCallback(
    async (tok: string) => {
      setLoading(true);
      try {
        await authApi.verifyEmail(tok.trim());
        setVerified(true);
        await refreshUser();
        toast.success('Email address verified!');
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
          'Verification failed. Check token validity.';
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    },
    [refreshUser],
  );

  useEffect(() => {
    if (!initialUrlToken) return;
    let active = true;
    authApi
      .verifyEmail(initialUrlToken.trim())
      .then(async () => {
        if (!active) return;
        setVerified(true);
        await refreshUser();
        toast.success('Email address verified!');
      })
      .catch((err: unknown) => {
        if (!active) return;
        const msg =
          (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
          'Verification failed. Check token validity.';
        toast.error(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialUrlToken, refreshUser]);

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[#070b1e]">
      <div className="w-full max-w-md glass-card space-y-5">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-6 h-6 text-purple-400" />
          <h1 className="text-xl font-bold text-white">Verify Account Email</h1>
        </div>

        {verified ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-emerald-300 text-sm">
              <CheckCircle2 className="w-5 h-5" />
              Your email address has been verified.
            </div>
            <Link to="/dashboard" className="btn-primary w-full">
              Continue to Dashboard
            </Link>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitToken(token);
            }}
            className="space-y-4"
          >
            <p className="text-xs text-slate-400">
              Paste the email verification token delivered to your inbox (or dev outbox).
            </p>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste verification token"
                className="input-field !pl-10"
              />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Verifying...' : 'Verify Email'}
            </button>
            <div className="text-center text-xs">
              <Link to="/dashboard" className="text-blue-400 hover:text-blue-300">
                Go to Dashboard
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
