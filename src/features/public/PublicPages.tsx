import { Link } from 'react-router-dom';
import { CreditCard, ShieldCheck, Mail, Lock, Building2, ArrowLeft } from 'lucide-react';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { EmptyState } from '@/components/ui/EmptyState';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { env } from '@/config/env';

export function PricingPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-32 sm:px-6 lg:px-8">
      <SectionHeading
        eyebrow="B2B SaaS Subscriptions"
        title="Organization-level plans. Free for residents."
        description="SmartBuild AI is licensed to building organizations — apartment associations, hostel & PG owners, gated communities, educational institutions, and property management companies. Residents never pay an individual SmartBuild subscription."
      />

      <div className="mt-10">
        <EmptyState
          icon={<CreditCard className="h-6 w-6" />}
          title="No subscription plans published yet."
          description="Subscription plan names, monthly/annual billing cycles, resident & building limits, and AI usage quotas are configured dynamically by the Platform Super Admin in Supabase — SmartBuild AI never displays hardcoded or unverified pricing."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <StatusIndicator label="Supabase Backend" connected={env.isSupabaseConfigured} />
              <Link to="/contact">
                <Button variant="outline" size="sm">
                  Contact Sales
                </Button>
              </Link>
            </div>
          }
        />
      </div>
    </main>
  );
}

export function AboutPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-32 sm:px-6 lg:px-8">
      <SectionHeading
        eyebrow="About SmartBuild AI"
        title="Built from scratch for multi-tenant reliability."
        description="SmartBuild AI replaces fragmented spreadsheets, WhatsApp groups, and leaky legacy tools with a strictly isolated, AI-native operating system for residential properties."
      />

      <div className="mt-10 grid gap-6 md:grid-cols-2">
        <Card>
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          <h3 className="mt-4 text-lg font-bold text-white">Row-Level Data Isolation</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Every organization and building record is isolated at the PostgreSQL Row Level Security
            layer. Selecting one building or changing one module never mutates unrelated settings.
          </p>
        </Card>
        <Card>
          <Building2 className="h-5 w-5 text-sky-400" />
          <h3 className="mt-4 text-lg font-bold text-white">Zero Fabricated Data</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            No fake residents, no fake IoT readings, and no hardcoded demo metrics. Dashboards
            compute exclusively from real tenant records and show transparent empty states when
            unpopulated.
          </p>
        </Card>
      </div>
    </main>
  );
}

export function ContactPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-24 pt-32 sm:px-6 lg:px-8">
      <SectionHeading
        eyebrow="Contact"
        title="Connect with the SmartBuild AI team."
        description="Planning a multi-building rollout for an apartment association, hostel group, or campus residence? Configure your backend environment to enable live onboarding inquiries."
      />

      <div className="mt-10">
        <EmptyState
          icon={<Mail className="h-6 w-6" />}
          title="Contact submission service not connected yet."
          description="Connect Supabase (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`) in `.env.local` to persist organization inquiries and trigger automated email notifications."
          action={
            <Link to="/">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Return to Landing Page
              </Button>
            </Link>
          }
        />
      </div>
    </main>
  );
}

export function AuthPlaceholderPage({ mode }: { mode: 'login' | 'register' }) {
  const isRegister = mode === 'register';
  return (
    <main className="mx-auto max-w-xl px-4 pb-24 pt-32 sm:px-6 lg:px-8">
      <Card className="p-8">
        <div className="flex items-center justify-between">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Lock className="h-5 w-5" />
          </div>
          <StatusIndicator label="Supabase Auth" connected={env.isSupabaseConfigured} />
        </div>

        <h1 className="mt-6 font-display text-2xl font-bold text-white">
          {isRegister ? 'Register Your Organization' : 'Sign In to SmartBuild AI'}
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
          {isRegister
            ? 'Organization onboarding (building type, floors, units, capacity, address, currency, and administrator assignment) is scheduled as the next step in Phase 1B & Phase 2 once you approve the Phase 1 foundation.'
            : 'Role-isolated authentication for Platform Super Admin, Organization Owner, Building Manager, Finance Manager, Security Guard, Maintenance Staff, and Residents will connect here via Supabase Auth.'}
        </p>

        {!env.isSupabaseConfigured ? (
          <div className="mt-6 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs leading-relaxed text-amber-200/90">
            <strong>Backend Not Configured:</strong> Copy <code>.env.example</code> to{' '}
            <code>.env.local</code> and add <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> to enable real authentication.
          </div>
        ) : null}

        <div className="mt-7 flex flex-wrap gap-3">
          <Link to="/">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to 3D Landing
            </Button>
          </Link>
          <Link to={isRegister ? '/login' : '/register'}>
            <Button variant="ghost">
              {isRegister ? 'Already have an account? Sign In' : 'Need an organization account?'}
            </Button>
          </Link>
        </div>
      </Card>
    </main>
  );
}
