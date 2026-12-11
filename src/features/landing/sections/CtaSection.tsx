import { Link } from 'react-router-dom';
import { ArrowRight, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/AuthContext';

export function CtaSection() {
  const { isAuthenticated } = useAuth();

  return (
    <section className="relative border-t border-slate-800/70 bg-obsidian-950 py-24">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl border border-sky-500/30 bg-gradient-to-br from-obsidian-900 via-obsidian-900 to-sky-950/40 p-8 text-center shadow-glass-lg sm:p-14">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-500/15 text-sky-400">
            <Building2 className="h-6 w-6" />
          </div>
          <h2 className="mt-6 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Ready to onboard your first building?
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
            Register your organization, configure your building type and capacity with zero
            pre-filled demo records, and invite your team with strict role-based isolation.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <Link to={isAuthenticated ? '/account' : '/register'}>
              <Button size="lg" rightIcon={<ArrowRight className="h-4 w-4" />}>
                Register Organization
              </Button>
            </Link>
            <Link to={isAuthenticated ? '/workspace' : '/login'}>
              <Button variant="outline" size="lg">
                {isAuthenticated ? 'Open Operations Workspace' : 'Sign In to Workspace'}
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
