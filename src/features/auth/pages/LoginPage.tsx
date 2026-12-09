import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Loader2, AlertTriangle, ArrowRight } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { env } from '@/config/env';
import { signInWithEmail } from '@/services/auth/authService';
import { useAuth } from '@/features/auth/AuthContext';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { sessionExpired, clearSessionExpiredNotice } = useAuth();
  const routeState = (location.state as { from?: string; expired?: boolean } | null) ?? null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showExpiredBanner = Boolean(sessionExpired || routeState?.expired);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearSessionExpiredNotice();
    setSubmitting(true);

    const result = await signInWithEmail({ email, password });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? 'Unable to sign in.');
      return;
    }

    const destination =
      routeState?.from && routeState.from !== '/login' ? routeState.from : '/account';
    navigate(destination, { replace: true });
  };

  return (
    <main className="mx-auto max-w-md px-4 pb-24 pt-28 sm:px-6">
      <Card className="p-7 sm:p-8">
        <div className="flex items-center justify-between">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Lock className="h-5 w-5" />
          </div>
          <StatusIndicator label="Supabase Auth" connected={env.isSupabaseConfigured} />
        </div>

        <h1 className="mt-6 font-display text-2xl font-bold text-white">
          Sign In to SmartBuild AI
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Sign in with your organization or resident email. Roles are loaded directly from
          PostgreSQL after authentication.
        </p>

        {showExpiredBanner ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>Your previous session expired. Please sign in again to continue.</span>
          </div>
        ) : null}

        {error ? (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-slate-300">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@organization.com"
              className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                Forgot password?
              </Link>
            </div>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <Button
            type="submit"
            disabled={submitting || !env.isSupabaseConfigured}
            className="w-full"
            leftIcon={submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
            rightIcon={!submitting ? <ArrowRight className="h-4 w-4" /> : undefined}
          >
            {submitting ? 'Signing In...' : 'Sign In'}
          </Button>
        </form>

        <div className="mt-6 border-t border-slate-800 pt-5 text-center text-xs text-slate-400">
          Don’t have an account yet?{' '}
          <Link to="/register" className="font-semibold text-sky-400 hover:text-sky-300">
            Create an account
          </Link>
        </div>
      </Card>
    </main>
  );
}
