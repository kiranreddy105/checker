import { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Mail, ShieldCheck } from 'lucide-react';
import { authApi } from '../services/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await authApi.forgotPassword(email.trim());
      setSubmitted(true);
      toast.success('If the email exists, reset instructions were sent.');
    } catch {
      toast.error('Failed to process password reset request');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[#070b1e]">
      <div className="w-full max-w-md glass-card space-y-5">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-6 h-6 text-purple-400" />
          <h1 className="text-xl font-bold text-white">Reset Your Password</h1>
        </div>

        {submitted ? (
          <div className="space-y-4 text-sm text-slate-300">
            <p>
              If an active account matches <span className="text-white font-semibold">{email}</span>, a secure
              expiring reset token has been dispatched via email (or the server dev outbox when SMTP is not configured).
            </p>
            <div className="flex gap-3">
              <Link to="/reset-password" className="btn-primary flex-1">
                Enter Reset Token
              </Link>
              <Link to="/login" className="btn-secondary">
                Back to Login
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-xs text-slate-400">
              Enter your account email address to request an expiring password reset token.
            </p>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@university.edu"
                className="input-field !pl-10"
              />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Sending...' : 'Request Reset Token'}
            </button>
            <div className="text-center text-xs">
              <Link to="/login" className="text-blue-400 hover:text-blue-300">
                Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
