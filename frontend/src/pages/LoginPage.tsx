import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export default function LoginPage() {
  const { login, googleLogin, publicConfig } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const clientId = publicConfig?.google_client_id;
    if (!publicConfig?.has_google_oauth || !clientId || !googleBtnRef.current) return;

    let cancelled = false;
    const initGis = () => {
      if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (resp) => {
          if (!resp.credential) return;
          setLoading(true);
          try {
            await googleLogin(resp.credential, rememberMe);
            toast.success('Signed in with Google');
            navigate('/dashboard');
          } catch {
            toast.error('Google sign-in failed');
          } finally {
            setLoading(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        size: 'large',
        width: 340,
        text: 'continue_with',
      });
    };

    if (window.google?.accounts?.id) {
      initGis();
      return;
    }

    const existing = document.getElementById('sg-google-gsi') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', initGis);
      return () => {
        cancelled = true;
        existing.removeEventListener('load', initGis);
      };
    }

    const script = document.createElement('script');
    script.id = 'sg-google-gsi';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGis;
    document.head.appendChild(script);
    return () => {
      cancelled = true;
    };
  }, [publicConfig?.has_google_oauth, publicConfig?.google_client_id, googleLogin, rememberMe, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email.trim(), password, rememberMe);
      toast.success('Welcome back to ScribeGuard AI');
      navigate('/dashboard');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Login failed. Check your credentials.';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#070b1e]">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <Link to="/" className="inline-flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-blue-500 flex items-center justify-center shadow-lg shadow-purple-500/30">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <span className="text-2xl font-extrabold text-white">
              ScribeGuard <span className="text-blue-400">AI</span>
            </span>
          </Link>
          <p className="text-sm text-slate-400">Sign in to your private academic writing workspace</p>
        </div>

        <form onSubmit={handleSubmit} className="glass-card space-y-5">
          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300" htmlFor="login-email">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@university.edu"
                className="input-field !pl-10"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300" htmlFor="login-password">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="input-field !pl-10 !pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-3 text-slate-400 hover:text-white cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded accent-purple-600"
              />
              Remember me
            </label>
            <Link to="/forgot-password" className="text-blue-400 hover:text-blue-300 font-medium">
              Forgot password?
            </Link>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? 'Signing in...' : 'Sign In'}
          </button>

          {publicConfig?.has_google_oauth && (
            <div className="pt-3 border-t border-slate-800 space-y-2 flex flex-col items-center">
              <span className="text-[11px] uppercase tracking-wider text-slate-500">Or continue with Google</span>
              <div ref={googleBtnRef} className="flex justify-center min-h-[40px]" />
            </div>
          )}

          <p className="text-center text-xs text-slate-400 pt-1">
            New to ScribeGuard AI?{' '}
            <Link to="/register" className="text-purple-400 hover:text-purple-300 font-semibold">
              Create an account
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
