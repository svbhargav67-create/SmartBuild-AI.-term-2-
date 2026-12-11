import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  MessageSquareWarning,
  Wrench,
  ShieldCheck,
  Wallet,
  CreditCard,
  Crown,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { ROLE_DEFINITIONS } from '@/types/roles';
import { computeScopedCapabilities } from '@/services/bms/helpers';
import { listBuildings } from '@/services/bms/organizationService';
import type { BuildingDetail, ScopedRoleCapabilities } from '@/services/bms/types';
import { cn } from '@/lib/cn';

export interface WorkspaceNavItem {
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
  visible: (caps: ScopedRoleCapabilities) => boolean;
}

export const WORKSPACE_NAV_ITEMS: WorkspaceNavItem[] = [
  {
    label: 'Dashboard',
    to: '/workspace',
    icon: LayoutDashboard,
    visible: () => true,
  },
  {
    label: 'Organization & Buildings',
    to: '/workspace/organization',
    icon: Building2,
    visible: (c) => c.canManageOrganization || c.canManageBuildings,
  },
  {
    label: 'Complaints',
    to: '/workspace/complaints',
    icon: MessageSquareWarning,
    visible: (c) =>
      c.canManageComplaints || c.isResidentOrStudent || c.isMaintenanceStaff || c.isPlatformSuperAdmin,
  },
  {
    label: 'Maintenance',
    to: '/workspace/maintenance',
    icon: Wrench,
    visible: (c) => c.canManageMaintenance || c.isMaintenanceStaff || c.isPlatformSuperAdmin,
  },
  {
    label: 'Visitors',
    to: '/workspace/visitors',
    icon: ShieldCheck,
    visible: (c) => c.canManageVisitors || c.isResidentOrStudent || c.isPlatformSuperAdmin,
  },
  {
    label: 'Finance',
    to: '/workspace/finance',
    icon: Wallet,
    visible: (c) =>
      c.canViewBuildingFinance || c.canViewSubscriptions || c.isResidentOrStudent,
  },
  {
    label: 'Subscription',
    to: '/workspace/subscription',
    icon: CreditCard,
    visible: (c) => c.canViewSubscriptions,
  },
  {
    label: 'Platform Admin',
    to: '/platform',
    icon: Crown,
    visible: (c) => c.isPlatformSuperAdmin,
  },
];

export interface WorkspaceContextData {
  organizationId: string | null;
  buildingId: string | null;
  buildings: BuildingDetail[];
  activeBuilding: BuildingDetail | null;
  capabilities: ScopedRoleCapabilities;
  reloadBuildings: () => Promise<void>;
}

export function WorkspaceLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: (ctx: WorkspaceContextData) => ReactNode;
}) {
  const location = useLocation();
  const {
    profile,
    organizations,
    organizationMemberships,
    buildingMemberships,
    activeOrganizationId,
    activeBuildingId,
    schemaSyncWarning,
    switchOrganization,
    switchBuilding,
  } = useAuth();

  const [buildings, setBuildings] = useState<BuildingDetail[]>([]);
  const [buildingsError, setBuildingsError] = useState<string | null>(null);

  const loadOrgBuildings = async (orgId: string | null) => {
    if (!orgId) {
      setBuildings([]);
      setBuildingsError(null);
      return;
    }
    const res = await listBuildings(orgId, { page: 1, pageSize: 100 });
    if (res.ok && res.data) {
      setBuildings(res.data.items);
      setBuildingsError(null);
      if (!activeBuildingId && res.data.items.length === 1) {
        switchBuilding(res.data.items[0].id);
      }
    } else {
      setBuildings([]);
      setBuildingsError(res.error ?? 'Unable to load authorized buildings.');
    }
  };

  useEffect(() => {
    void loadOrgBuildings(activeOrganizationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrganizationId]);

  const capabilities = useMemo(
    () =>
      computeScopedCapabilities({
        isPlatformSuperAdmin: Boolean(profile?.isPlatformSuperAdmin),
        organizationMemberships,
        buildingMemberships,
        activeOrganizationId,
        activeBuildingId,
      }),
    [
      profile?.isPlatformSuperAdmin,
      organizationMemberships,
      buildingMemberships,
      activeOrganizationId,
      activeBuildingId,
    ]
  );

  const activeBuilding = useMemo(
    () => buildings.find((b) => b.id === activeBuildingId) ?? null,
    [buildings, activeBuildingId]
  );

  const visibleNav = useMemo(
    () => WORKSPACE_NAV_ITEMS.filter((item) => item.visible(capabilities)),
    [capabilities]
  );

  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 pt-24 sm:px-6 lg:px-8">
      {/* Top Scope & Role Bar */}
      <div className="rounded-2xl border border-slate-800/90 bg-obsidian-900/75 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="sky">Operations Workspace</Badge>
              {capabilities.roles.map((roleId) => (
                <Badge key={roleId} tone="emerald">
                  {ROLE_DEFINITIONS[roleId]?.title ?? roleId}
                </Badge>
              ))}
            </div>
            <h1 className="mt-2 font-display text-2xl font-bold text-white sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="ws-org-select"
                className="block text-[11px] font-medium uppercase tracking-wider text-slate-400"
              >
                Organization
              </label>
              <select
                id="ws-org-select"
                value={activeOrganizationId ?? ''}
                onChange={(e) => switchOrganization(e.target.value)}
                disabled={organizations.length === 0}
                className="mt-1 rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none disabled:opacity-50"
              >
                <option value="">Select organization...</option>
                {organizations.map((org) => (
                  <option key={org.organizationId} value={org.organizationId}>
                    {org.organizationName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ws-bld-select"
                className="block text-[11px] font-medium uppercase tracking-wider text-slate-400"
              >
                Building Scope
              </label>
              <select
                id="ws-bld-select"
                value={activeBuildingId ?? ''}
                onChange={(e) => switchBuilding(e.target.value || null)}
                disabled={buildings.length === 0}
                className="mt-1 rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none disabled:opacity-50"
              >
                <option value="">All authorized buildings</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.buildingType.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Workspace Module Navigation */}
        <nav
          aria-label="Workspace Navigation"
          className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-3"
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors',
                  isActive
                    ? 'border border-sky-500/40 bg-sky-500/15 text-sky-200'
                    : 'border border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
          <Link
            to="/account"
            className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-800/60 hover:text-white"
          >
            <UserCheck className="h-3.5 w-3.5" />
            Account & Invites
          </Link>
        </nav>
      </div>

      {schemaSyncWarning ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{schemaSyncWarning}</span>
        </div>
      ) : null}

      {buildingsError ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{buildingsError}</span>
        </div>
      ) : null}

      <div className="mt-6">
        {!activeOrganizationId ? (
          <EmptyState
            icon={<Building2 className="h-5 w-5" />}
            title={
              organizations.length === 0
                ? 'No organization assigned yet'
                : 'Select an organization to continue'
            }
            description={
              organizations.length === 0
                ? 'Register your own organization to become its initial Organization Owner, or accept an invitation token from your Account Workspace. All data is strictly tenant-isolated via PostgreSQL RLS.'
                : 'Choose an authorized organization above to load your buildings and operational modules.'
            }
            action={
              <Link to="/account">
                <Button size="sm">
                  {organizations.length === 0
                    ? 'Register Organization or Accept Invite'
                    : 'Go to Account & Invitations'}
                </Button>
              </Link>
            }
          />
        ) : (
          children({
            organizationId: activeOrganizationId,
            buildingId: activeBuildingId,
            buildings,
            activeBuilding,
            capabilities,
            reloadBuildings: () => loadOrgBuildings(activeOrganizationId),
          })
        )}
      </div>
    </main>
  );
}
