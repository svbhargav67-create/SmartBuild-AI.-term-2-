import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { UserPlus, Loader2, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { env } from '@/config/env';
import { useAuth } from '@/features/auth/AuthContext';
import { SUPPORTED_AI_LANGUAGES, type SupportedLanguageCode } from '@/types/ai';
import { MIN_PASSWORD_LENGTH, signUpWithEmail } from '@/services/auth/authService';

export function RegisterPage() {
  const navigate = useNavigate();
  const { isAuthenticated, isLoading } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguageCode>('en');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const result = await signUpWithEmail({
      fullName,
      email,
      phone: phone.trim() || undefined,
      preferredLanguage,
      password,
    });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? 'Unable to create account.');
      return;
    }

    if (result.requiresEmailConfirmation) {
      setConfirmationSent(true);
      return;
    }

    navigate('/account', { replace: true });
  };

  if (!isLoading && isAuthenticated) {
    return <Navigate to="/account" replace />;
  }

  return (
    <main className="mx-auto max-w-md px-4 pb-24 pt-28 sm:px-6">
      <Card className="p-7 sm:p-8">
        <div className="flex items-center justify-between">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <UserPlus className="h-5 w-5" />
          </div>
          <StatusIndicator label="Supabase Auth" connected={env.isSupabaseConfigured} />
        </div>

        <h1 className="mt-6 font-display text-2xl font-bold text-white">
          Create Your Account
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Your profile is synchronized automatically by PostgreSQL. After confirming your email,
          sign in to register a new organization or accept an authorized invitation in your
          Account Workspace.
        </p>

        {confirmationSent ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-sm text-emerald-200">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              <span>Check your email to confirm registration</span>
            </div>
            <p className="text-xs leading-relaxed text-emerald-100/90">
              We sent a verification link to <strong>{email}</strong>. Once confirmed, sign in
              to open your Account Workspace, register a new organization, or accept an
              organization invitation.
            </p>
            <Link to="/login">
              <Button variant="outline" size="sm">
                Proceed to Sign In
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
              <label htmlFor="reg-name" className="block text-xs font-medium text-slate-300">
                Full Name *
              </label>
              <input
                id="reg-name"
                type="text"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-medium text-slate-300">
                Email Address *
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@organization.com"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-300">
                  Phone (optional)
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 ..."
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-lang" className="block text-xs font-medium text-slate-300">
                  Preferred Language
                </label>
                <select
                  id="reg-lang"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguageCode)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
                >
                  {SUPPORTED_AI_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label} ({l.nativeLabel})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-xs font-medium text-slate-300">
                Password * (min {MIN_PASSWORD_LENGTH} characters)
              </label>
              <input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="reg-confirm-password"
                className="block text-xs font-medium text-slate-300"
              >
                Confirm Password *
              </label>
              <input
                id="reg-confirm-password"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat your password"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-slate-800 bg-obsidian-950/70 px-3 py-2.5 text-[11px] text-slate-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Security notice: New accounts start with zero privileged roles until assigned
                by an organization owner, building manager, or verified invitation token.
              </span>
            </div>

            <Button
              type="submit"
              disabled={submitting || !env.isSupabaseConfigured}
              className="w-full"
              leftIcon={submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
            >
              {submitting ? 'Creating Account...' : 'Create Account'}
            </Button>
          </form>
        )}

        <div className="mt-6 border-t border-slate-800 pt-5 text-center text-xs text-slate-400">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-sky-400 hover:text-sky-300">
            Sign In
          </Link>
        </div>
      </Card>
    </main>
  );
}
