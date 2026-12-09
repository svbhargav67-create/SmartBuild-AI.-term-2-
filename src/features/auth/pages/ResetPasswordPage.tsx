import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Loader2, CheckCircle2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { MIN_PASSWORD_LENGTH, updateAuthenticatedPassword } from '@/services/auth/authService';
import { useAuth } from '@/features/auth/AuthContext';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const { isAuthenticated, isPasswordRecovery } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);

  const canReset = isAuthenticated || isPasswordRecovery;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const result = await updateAuthenticatedPassword(newPassword);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? 'Unable to update password.');
      return;
    }

    setUpdated(true);
  };

  return (
    <main className="mx-auto max-w-md px-4 pb-24 pt-28 sm:px-6">
      <Card className="p-7 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
          <KeyRound className="h-5 w-5" />
        </div>

        <h1 className="mt-6 font-display text-2xl font-bold text-white">
          Set New Password
        </h1>

        {updated ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-xs text-emerald-200">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              <span>Password updated successfully</span>
            </div>
            <Button size="sm" onClick={() => navigate('/account', { replace: true })}>
              Continue to Account Workspace
            </Button>
          </div>
        ) : !canReset ? (
          <div className="mt-6 space-y-4 text-sm text-slate-400">
            <p>
              Open the password recovery link sent to your email to establish a recovery
              session before setting a new password.
            </p>
            <Link to="/forgot-password">
              <Button variant="outline" size="sm">
                Request Recovery Link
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
              <label htmlFor="reset-password" className="block text-xs font-medium text-slate-300">
                New Password (min {MIN_PASSWORD_LENGTH} characters)
              </label>
              <input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password"
                className="block text-xs font-medium text-slate-300"
              >
                Confirm New Password
              </label>
              <input
                id="reset-confirm-password"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="w-full"
              leftIcon={submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
            >
              {submitting ? 'Updating Password...' : 'Update Password'}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
