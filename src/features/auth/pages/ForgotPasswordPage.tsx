import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Loader2, CheckCircle2, ArrowLeft } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { env } from '@/config/env';
import { requestPasswordResetEmail } from '@/services/auth/authService';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const result = await requestPasswordResetEmail(email);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? 'Unable to send password reset email.');
      return;
    }

    setSent(true);
  };

  return (
    <main className="mx-auto max-w-md px-4 pb-24 pt-28 sm:px-6">
      <Card className="p-7 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
          <Mail className="h-5 w-5" />
        </div>

        <h1 className="mt-6 font-display text-2xl font-bold text-white">
          Reset Your Password
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Enter your registered email address and we will send a secure Supabase password
          recovery link.
        </p>

        {sent ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-xs text-emerald-200">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              <span>Recovery email requested</span>
            </div>
            <p className="leading-relaxed">
              If an account exists for <strong>{email}</strong>, a password recovery link has
              been sent. Follow the link to set a new password.
            </p>
            <Link to="/login">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back to Sign In
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            ) : null}

            <div>
              <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-300">
                Email Address
              </label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@organization.com"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <Button
              type="submit"
              disabled={submitting || !env.isSupabaseConfigured}
              className="w-full"
              leftIcon={submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
            >
              {submitting ? 'Sending Reset Link...' : 'Send Reset Link'}
            </Button>
          </form>
        )}

        <div className="mt-6 border-t border-slate-800 pt-5 text-center text-xs text-slate-400">
          <Link to="/login" className="font-medium text-sky-400 hover:text-sky-300">
            Return to Sign In
          </Link>
        </div>
      </Card>
    </main>
  );
}
