import { Link } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { env } from '@/config/env';
import { resolveAiProxyStatus } from '@/config/aiProxyStatus';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { useAuth } from '@/features/auth/AuthContext';

export function PublicFooter() {
  const { isAuthenticated } = useAuth();
  const aiProxyStatus = resolveAiProxyStatus();
  return (
    <footer className="border-t border-slate-800/80 bg-obsidian-950">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <Link to="/" className="inline-flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-400">
                <Building2 className="h-5 w-5" />
              </div>
              <span className="font-display text-lg font-bold text-white">
                SmartBuild <span className="text-sky-400">AI</span>
              </span>
            </Link>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-400">
              Intelligent Buildings. Connected Living. A multi-tenant, role-isolated building
              management platform engineered for apartments, hostels, PGs, gated communities, and
              student residences.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <StatusIndicator label="Supabase Backend" connected={env.isSupabaseConfigured} />
              <StatusIndicator
                label="AI Proxy"
                connected={aiProxyStatus.configured}
                statusText={aiProxyStatus.statusText}
                tone={aiProxyStatus.tone}
                title={aiProxyStatus.detail}
              />
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Platform
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
              <li>
                <a href="/#architecture" className="hover:text-white">
                  3D Architecture
                </a>
              </li>
              <li>
                <a href="/#solutions" className="hover:text-white">
                  Building Types
                </a>
              </li>
              <li>
                <a href="/#roles" className="hover:text-white">
                  7-Role RBAC
                </a>
              </li>
              <li>
                <Link to="/pricing" className="hover:text-white">
                  SaaS Subscriptions
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Organization
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
              <li>
                <Link to="/about" className="hover:text-white">
                  About SmartBuild AI
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-white">
                  Contact Sales
                </Link>
              </li>
              <li>
                <Link to="/login" className="hover:text-white">
                  Sign In
                </Link>
              </li>
              <li>
                <Link to={isAuthenticated ? '/account' : '/register'} className="hover:text-white">
                  Register Organization
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-slate-800/80 pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} SmartBuild AI. Multi-tenant architecture with strict RLS.</p>
          <p>Zero fabricated metrics. All operational data is strictly tenant-owned.</p>
        </div>
      </div>
    </footer>
  );
}
