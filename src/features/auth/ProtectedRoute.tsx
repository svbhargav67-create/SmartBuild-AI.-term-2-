import type { ReactNode } from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { Loader2, ShieldAlert, ArrowLeft } from 'lucide-react';
import type { RoleId } from '@/types/roles';
import { useAuth } from '@/features/auth/AuthContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

export interface ProtectedRouteProps {
  children: ReactNode;
  /** Optional backend-verified roles required to view this route. */
  allowedRoles?: readonly RoleId[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { isLoading, isAuthenticated, sessionExpired, hasRole } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <main className="flex min-h-[70vh] items-center justify-center px-4 pt-24">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-obsidian-900/80 px-6 py-4 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
          <span>Verifying session and backend permissions...</span>
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname, expired: sessionExpired }}
      />
    );
  }

  if (allowedRoles && allowedRoles.length > 0 && !hasRole(allowedRoles)) {
    return (
      <main className="mx-auto max-w-xl px-4 pb-24 pt-32 sm:px-6">
        <Card className="p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold text-white">
            Access Restricted
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Your account does not hold the backend-assigned role required to view this page.
            Roles are enforced strictly by PostgreSQL Row Level Security and cannot be
            self-assigned.
          </p>
          <div className="mt-6 flex gap-3">
            <Link to="/account">
              <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Go to Account Workspace
              </Button>
            </Link>
          </div>
        </Card>
      </main>
    );
  }

  return <>{children}</>;
}
