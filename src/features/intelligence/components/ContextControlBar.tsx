import { Building2, ShieldAlert, Info } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { BUILDING_TYPES, type BuildingType } from '@/types/organization';
import { ROLE_LIST, type RoleId } from '@/types/roles';
import { SUPPORTED_AI_LANGUAGES, type SupportedLanguageCode } from '@/types/ai';
import { env } from '@/config/env';
import { adaptionClient } from '@/services/adaption/adaptionClient';
import type { WorkspaceContextDraft } from '@/features/intelligence/state/intelligenceStore';

export interface ContextControlBarProps {
  draft: WorkspaceContextDraft;
  onChange: (next: WorkspaceContextDraft) => void;
  isContextReady: boolean;
}

export function ContextControlBar({
  draft,
  onChange,
  isContextReady,
}: ContextControlBarProps) {
  const adaptionStatus = adaptionClient.getStatus();

  return (
    <Card className="border-slate-800/90 bg-obsidian-900/90">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">
              Organization, Building & Role Context
            </h2>
            <p className="text-xs text-slate-400">
              Select your building type and active role explicitly. Changing organization or
              building IDs isolates all complaints, decisions, feedback, and exports.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <StatusIndicator label="Supabase DB" connected={env.isSupabaseConfigured} />
          <StatusIndicator label="Backend Auth" connected={env.isSupabaseConfigured} />
          <StatusIndicator label="Adaption Model" connected={adaptionStatus.configured} />
        </div>
      </div>

      {/* Honest limitation banner when backend/Adaption are not configured */}
      {!env.isSupabaseConfigured || !adaptionStatus.configured ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/90">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Session-Only Mode (Honest System State):</strong> Supabase persistence,
            backend authentication, and live Adaption model inference are currently{' '}
            <span className="font-semibold text-amber-300">Not Configured</span>. Complaint
            analysis runs via the local deterministic rule engine (never represented as trained
            AI model inference), and records remain in local browser memory for this session.
          </div>
        </div>
      ) : null}

      <div className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Organization ID *
          </label>
          <input
            type="text"
            value={draft.organizationId}
            onChange={(e) => onChange({ ...draft, organizationId: e.target.value })}
            placeholder="e.g. org-horizon"
            className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Building ID *
          </label>
          <input
            type="text"
            value={draft.buildingId}
            onChange={(e) => onChange({ ...draft, buildingId: e.target.value })}
            placeholder="e.g. bld-tower-a"
            className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Building Name *
          </label>
          <input
            type="text"
            value={draft.buildingName}
            onChange={(e) => onChange({ ...draft, buildingName: e.target.value })}
            placeholder="e.g. Tower A"
            className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Building Type *
          </label>
          <select
            value={draft.buildingType}
            onChange={(e) =>
              onChange({ ...draft, buildingType: e.target.value as BuildingType | '' })
            }
            className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
          >
            <option value="">Select building type...</option>
            {BUILDING_TYPES.map((bt) => (
              <option key={bt.id} value={bt.id}>
                {bt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Active User Role *
          </label>
          <select
            value={draft.userRole}
            onChange={(e) => onChange({ ...draft, userRole: e.target.value as RoleId | '' })}
            className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
          >
            <option value="">Select user role...</option>
            {ROLE_LIST.map((role) => (
              <option key={role.id} value={role.id}>
                {role.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Language
          </label>
          <select
            value={draft.language}
            onChange={(e) =>
              onChange({ ...draft, language: e.target.value as SupportedLanguageCode })
            }
            className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
          >
            {SUPPORTED_AI_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label} ({lang.nativeLabel})
              </option>
            ))}
          </select>
        </div>
      </div>

      {!isContextReady ? (
        <div className="mt-4 flex items-center gap-2 text-xs text-sky-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            Enter Organization ID, Building ID, Building Name, Building Type, and Active Role to
            activate the building-isolated intelligence workspace.
          </span>
        </div>
      ) : null}
    </Card>
  );
}
