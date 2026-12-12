import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, ChevronDown, Mic, ShieldCheck, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { ArchitecturalBuildingCanvas } from '@/features/landing/scene/ArchitecturalBuildingCanvas';
import { useAuth } from '@/features/auth/AuthContext';
import { env } from '@/config/env';
import { resolveAiProxyStatus } from '@/config/aiProxyStatus';

export function HeroSection() {
  const heroProgressRef = useRef(0);
  const { isAuthenticated } = useAuth();
  const aiProxyStatus = resolveAiProxyStatus();

  return (
    <section className="relative overflow-hidden pt-28 pb-20 lg:pt-32 lg:pb-24">
      {/* Subtle architectural grid + atmospheric glow */}
      <div className="pointer-events-none absolute inset-0 architectural-grid opacity-60" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-radial-glow" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Left Narrative Column */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6"
          >
            <Badge tone="sky" className="mb-6">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
              AI-Powered Multi-Tenant Building OS
            </Badge>

            <h1 className="font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl lg:leading-[1.06]">
              Intelligent Buildings.{' '}
              <span className="text-gradient-brand">Connected Living.</span>
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
              One centralized, strictly isolated operating system for apartments, hostels, PGs,
              gated communities, and student residences — uniting multilingual AI voice support,
              complaint resolution, dual-ledger finance, and gate security.
            </p>

            {/* Primary CTAs */}
            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Link to={isAuthenticated ? '/account' : '/register'}>
                <Button size="lg" rightIcon={<ArrowRight className="h-4 w-4" />}>
                  Configure Your Organization
                </Button>
              </Link>
              <a href="#architecture">
                <Button
                  variant="outline"
                  size="lg"
                  rightIcon={<ChevronDown className="h-4 w-4" />}
                >
                  Explore 3D Building
                </Button>
              </a>
            </div>

            {/* Key Architectural Pillars (no fake metrics) */}
            <div className="mt-10 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-800/80 bg-obsidian-900/65 p-3.5">
                <Mic className="h-4 w-4 text-sky-400" />
                <div className="mt-2 text-xs font-semibold text-white">5-Language AI Voice</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  EN · KN · HI · TA · TE
                </div>
              </div>
              <div className="rounded-xl border border-slate-800/80 bg-obsidian-900/65 p-3.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <div className="mt-2 text-xs font-semibold text-white">7 Isolated Roles</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Strict RLS & RBAC
                </div>
              </div>
              <div className="rounded-xl border border-slate-800/80 bg-obsidian-900/65 p-3.5">
                <Building2 className="h-4 w-4 text-indigo-400" />
                <div className="mt-2 text-xs font-semibold text-white">Multi-Building Org</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Independent configs
                </div>
              </div>
            </div>

            {/* Transparent environment status */}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <StatusIndicator label="Supabase" connected={env.isSupabaseConfigured} />
              <StatusIndicator
                label="AI Proxy"
                connected={aiProxyStatus.configured}
                statusText={aiProxyStatus.statusText}
                tone={aiProxyStatus.tone}
                title={aiProxyStatus.detail}
              />
            </div>
          </motion.div>

          {/* Right 3D Architectural Tower Viewport */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6"
          >
            <div className="h-[440px] w-full sm:h-[520px] lg:h-[580px]">
              <ArchitecturalBuildingCanvas
                scrollProgressRef={heroProgressRef}
                activeChapter={-1}
                mode="hero"
              />
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
