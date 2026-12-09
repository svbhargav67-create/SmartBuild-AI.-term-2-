import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ShieldCheck,
  LogOut,
  Ticket,
  AlertTriangle,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ROLE_DEFINITIONS } from '@/types/roles';
import { useAuth } from '@/features/auth/AuthContext';
import { listBuildings } from '@/services/bms/organizationService';
import type { BuildingDetail } from '@/services/bms/types';

export function AccountWorkspacePage() {
  const {
    user,
    profile,
    authorizedRoles,
    organizations,
    buildingMemberships,
    activeOrganizationId,
    activeBuildingId,
    schemaSyncWarning,
    switchOrganization,
    switchBuilding,
    refreshAuthorization,
    acceptInvitation,
    signOut,
  } = useAuth();

  const [inviteToken, setInviteToken] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<{ tone: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [refreshing, setRefreshing] = useState(false);
  const [orgBuildings, setOrgBuildings] = useState<BuildingDetail[]>([]);
  const [buildingsLoading, setBuildingsLoading] = useState(false);
  const [buildingsError, setBuildingsError] = useState<string | null>(null);

  const loadAuthorizedBuildings = useCallback(async (orgId: string | null) => {
    if (!orgId) {
      setOrgBuildings([]);
      setBuildingsError(null);
      return;
    }
    setBuildingsLoading(true);
    setBuildingsError(null);
    const res = await listBuildings(orgId, { page: 1, pageSize: 100 });
    setBuildingsLoading(false);
    if (res.ok && res.data) {
      setOrgBuildings(res.data.items);
    } else {
      setOrgBuildings([]);
      setBuildingsError(res.error ?? 'Unable to load authorized buildings.');
    }
  }, []);

  useEffect(() => {
    void loadAuthorizedBuildings(activeOrganizationId);
  }, [activeOrganizationId, loadAuthorizedBuildings]);

  const activeOrgSummary = organizations.find((o) => o.organizationId === activeOrganizationId);

  const visibleBuildings: Array<{
    key: string;
    buildingId: string;
    buildingName: string;
    buildingType: string;
    roleLabel: string;
  }> = activeOrganizationId
    ? orgBuildings.map((b) => {
        const directRoles = buildingMemberships
          .filter((m) => m.isActive && m.buildingId === b.id && m.organizationId === activeOrganizationId)
          .map((m) => m.role);
        const roleLabel =
          directRoles.length > 0
            ? directRoles.join(', ')
            : activeOrgSummary?.rolesInOrganization.join(', ') || 'authorized';
        return {
          key: b.id,
          buildingId: b.id,
          buildingName: b.name,
          buildingType: b.buildingType,
          roleLabel,
        };
      })
    : buildingMemberships.map((m) => ({
        key: m.id,
        buildingId: m.buildingId,
        buildingName: m.buildingName,
        buildingType: m.buildingType,
        roleLabel: m.role,
      }));

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteMessage(null);
    setInviteBusy(true);
    const res = await acceptInvitation(inviteToken);
    setInviteBusy(false);

    if (!res.ok) {
      setInviteMessage({ tone: 'err', text: res.error ?? 'Unable to accept invitation.' });
      return;
    }

    setInviteToken('');
    setInviteMessage({
      tone: 'ok',
      text: 'Invitation accepted. Your organization memberships have been refreshed.',
    });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshAuthorization();
    await loadAuthorizedBuildings(activeOrganizationId);
    setRefreshing(false);
  };

  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-28 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Badge tone="sky">Authenticated Session</Badge>
          <h1 className="mt-3 font-display text-3xl font-bold text-white">
            {profile?.fullName ?? user?.email ?? 'Account Workspace'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {user?.email} · Roles and memberships are verified directly by PostgreSQL RLS.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            leftIcon={<RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />}
          >
            Sync Permissions
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void signOut()}
            leftIcon={<LogOut className="h-4 w-4" />}
          >
            Sign Out
          </Button>
        </div>
      </div>

      {schemaSyncWarning ? (
        <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Backend Schema Sync Notice:</strong> {schemaSyncWarning}
          </div>
        </div>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Backend-Verified Roles */}
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Backend-Verified Roles</h2>
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Read-only authorization state from <code>public.profiles</code>,{' '}
            <code>organization_memberships</code>, and <code>building_memberships</code>.
          </p>

          {authorizedRoles.length === 0 ? (
            <div className="mt-5">
              <EmptyState
                icon={<ShieldCheck className="h-5 w-5" />}
                title="No roles assigned yet."
                description="Roles are assigned exclusively by an organization owner, building manager, or accepted invitation token."
                className="py-7"
              />
            </div>
          ) : (
            <div className="mt-5 flex flex-wrap gap-2">
              {authorizedRoles.map((roleId) => (
                <Badge key={roleId} tone="emerald">
                  {ROLE_DEFINITIONS[roleId]?.title ?? roleId}
                </Badge>
              ))}
            </div>
          )}
        </Card>

        {/* Organization Invitation Acceptance */}
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Accept Organization Invitation</h2>
            <Ticket className="h-5 w-5 text-sky-400" />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Enter a single-use invitation token issued to your email address. Verified
            atomically in PostgreSQL via <code>accept_organization_invitation</code>.
          </p>

          <form onSubmit={handleAcceptInvite} className="mt-4 space-y-3">
            <input
              type="text"
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="Paste invitation token..."
              className="w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            {inviteMessage ? (
              <div
                className={`rounded-xl border px-3 py-2 text-xs ${
                  inviteMessage.tone === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {inviteMessage.text}
              </div>
            ) : null}
            <Button
              type="submit"
              size="sm"
              disabled={inviteBusy || inviteToken.trim().length < 16}
              leftIcon={inviteBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
            >
              {inviteBusy ? 'Verifying Token...' : 'Accept Invitation'}
            </Button>
          </form>
        </Card>

        {/* Multi-Organization & Independent Building Switcher */}
        <Card className="lg:col-span-12">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-white">
                Organizations & Independent Buildings
              </h2>
              <p className="text-xs text-slate-400">
                Switch between organizations you belong to without cross-tenant data leakage.
              </p>
            </div>
            <Building2 className="h-5 w-5 text-sky-400" />
          </div>

          {organizations.length === 0 ? (
            <div className="mt-5">
              <EmptyState
                icon={<Building2 className="h-5 w-5" />}
                title="No organization memberships yet."
                description="Accept an organization invitation above or await assignment from your organization owner."
                className="py-8"
              />
            </div>
          ) : (
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Active Organization
                </label>
                <select
                  value={activeOrganizationId ?? ''}
                  onChange={(e) => switchOrganization(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="">Select organization...</option>
                  {organizations.map((org) => (
                    <option key={org.organizationId} value={org.organizationId}>
                      {org.organizationName} ({org.rolesInOrganization.join(', ')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Active Building (Independent Selection)
                </label>
                <select
                  value={activeBuildingId ?? ''}
                  onChange={(e) => switchBuilding(e.target.value || null)}
                  disabled={buildingsLoading || visibleBuildings.length === 0}
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none disabled:opacity-50"
                >
                  <option value="">
                    {buildingsLoading ? 'Loading buildings...' : 'Select building...'}
                  </option>
                  {visibleBuildings.map((b) => (
                    <option key={b.key} value={b.buildingId}>
                      {b.buildingName} ({b.buildingType.replace('_', ' ')} · {b.roleLabel})
                    </option>
                  ))}
                </select>
                {buildingsError ? (
                  <p className="mt-1.5 text-xs text-rose-300">{buildingsError}</p>
                ) : null}
              </div>
            </div>
          )}
        </Card>
      </div>
    </main>
  );
}
