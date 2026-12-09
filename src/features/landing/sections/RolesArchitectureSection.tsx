import { useState } from 'react';
import { Lock, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Badge } from '@/components/ui/Badge';
import { ROLE_LIST, type RoleId } from '@/types/roles';
import { cn } from '@/lib/cn';

export function RolesArchitectureSection() {
  const [selectedRoleId, setSelectedRoleId] = useState<RoleId>('organization_owner');
  const selectedRole = ROLE_LIST.find((r) => r.id === selectedRoleId) ?? ROLE_LIST[0];

  return (
    <section
      id="roles"
      className="relative border-t border-slate-800/70 bg-obsidian-950 py-24 lg:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Role-Based Access Control"
          title="Seven dedicated dashboards. Zero permission bleed."
          description="Roles are never merged into a single cluttered screen. One user can hold multiple authorized roles, yet every dashboard, navigation menu, and database query strictly enforces role and organization boundaries."
        />

        <div className="mt-12 grid gap-6 lg:grid-cols-12">
          {/* Role Selector Rail */}
          <div className="grid gap-2 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
            {ROLE_LIST.map((role, idx) => {
              const isSelected = role.id === selectedRoleId;
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setSelectedRoleId(role.id)}
                  className={cn(
                    'flex items-center justify-between rounded-xl border px-4 py-3.5 text-left transition-all',
                    isSelected
                      ? 'border-sky-500/60 bg-obsidian-850 text-white shadow-glass-sm'
                      : 'border-slate-800/80 bg-obsidian-900/50 text-slate-300 hover:border-slate-700 hover:bg-obsidian-900'
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-500">0{idx + 1}</span>
                    <div>
                      <div className="text-sm font-semibold">{role.title}</div>
                      <div className="text-[11px] uppercase tracking-wider text-slate-500">
                        Scope: {role.scope}
                      </div>
                    </div>
                  </div>
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full transition-opacity',
                      isSelected ? 'bg-sky-400 opacity-100' : 'bg-slate-600 opacity-40'
                    )}
                  />
                </button>
              );
            })}
          </div>

          {/* Selected Role Detail Panel */}
          <div className="lg:col-span-7">
            <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-800/80 bg-obsidian-900/80 p-7 sm:p-9">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Badge tone="sky">Scope: {selectedRole.scope.toUpperCase()}</Badge>
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-400">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    RLS Enforced
                  </span>
                </div>

                <h3 className={cn('mt-5 text-2xl font-bold sm:text-3xl', selectedRole.accentColor)}>
                  {selectedRole.title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
                  {selectedRole.summary}
                </p>

                <div className="mt-7">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Authorized Responsibilities
                  </h4>
                  <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                    {selectedRole.responsibilities.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-800/80 bg-obsidian-950/60 p-3.5 text-xs leading-relaxed text-slate-200"
                      >
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-7 flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <div className="text-xs font-semibold text-amber-300">
                    Strict Isolation Guarantee
                  </div>
                  <p className="mt-0.5 text-xs text-slate-300">{selectedRole.isolationRule}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
