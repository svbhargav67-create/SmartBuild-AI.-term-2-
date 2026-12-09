import { Mic, ClipboardCheck, Wallet, Bell, Cpu, BarChart3 } from 'lucide-react';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { SUPPORTED_AI_LANGUAGES } from '@/types/ai';

const CAPABILITY_ITEMS = [
  {
    icon: Mic,
    title: 'Multilingual AI Voice Assistant',
    badge: 'Confirmation-Gated',
    description:
      'Voice and text intake in English, Kannada, Hindi, Tamil, and Telugu. Classifies complaints, requests missing unit details, and requires resident confirmation before creating records.',
    tone: 'sky' as const,
  },
  {
    icon: ClipboardCheck,
    title: 'End-to-End Complaint Lifecycle',
    badge: 'Unique Tracked IDs',
    description:
      'Eight complaint categories, four priority levels, duplicate detection, technician work orders, before/after photo verification, resident confirmation, and reopening history.',
    tone: 'indigo' as const,
  },
  {
    icon: Wallet,
    title: 'Dual Financial Architecture',
    badge: 'Strictly Separated',
    description:
      'Resident-to-building billing (rent, hostel fees, utilities, expenses) is permanently isolated from Organization-to-SmartBuild SaaS subscription billing.',
    tone: 'emerald' as const,
  },
  {
    icon: Bell,
    title: 'Event-Driven Notifications',
    badge: 'Role-Scoped',
    description:
      'In-app, email, and push notifications triggered strictly by genuine complaint, payment, security, community, and subscription events — never fake alerts.',
    tone: 'amber' as const,
  },
  {
    icon: Cpu,
    title: 'IoT-Ready Smart Building Slots',
    badge: 'Honest Telemetry',
    description:
      'Architected for water tank sensors, smart electricity meters, and lift health monitoring. Unconnected hardware transparently displays a Not Configured state.',
    tone: 'neutral' as const,
  },
  {
    icon: BarChart3,
    title: 'Database-Backed Analytics',
    badge: 'Zero Sample Metrics',
    description:
      'Separate Building, Organization, and Platform analytics computed exclusively from live PostgreSQL records, with clear empty states before data exists.',
    tone: 'sky' as const,
  },
];

export function CapabilitiesSection() {
  return (
    <section
      id="capabilities"
      className="relative border-t border-slate-800/70 bg-obsidian-900/35 py-24 lg:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Platform Capabilities"
          title="Modular by design. Independent by default."
          description="Every module in SmartBuild AI operates independently — modifying notification preferences, building announcements, AI settings, or billing categories never leaks into another module."
        />

        {/* Supported AI Languages Strip */}
        <div className="mt-8 flex flex-wrap items-center gap-2">
          <span className="mr-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            AI Voice Languages:
          </span>
          {SUPPORTED_AI_LANGUAGES.map((lang) => (
            <Badge key={lang.code} tone="sky">
              {lang.label} · {lang.nativeLabel}
            </Badge>
          ))}
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {CAPABILITY_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} interactive>
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700/80 bg-obsidian-850 text-sky-400">
                    <Icon className="h-5 w-5" />
                  </div>
                  <Badge tone={item.tone}>{item.badge}</Badge>
                </div>
                <h3 className="mt-5 text-lg font-bold text-white">{item.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
                  {item.description}
                </p>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
