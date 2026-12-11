import { useEffect, useRef, useState } from 'react';
import { Building2, DoorOpen, Users, MailPlus, Loader2, CheckCircle2, Ban } from 'lucide-react';
import { WorkspaceLayout, type WorkspaceContextData } from '@/features/workspace/WorkspaceLayout';
import { useAuth } from '@/features/auth/AuthContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { BUILDING_TYPES, type BuildingType } from '@/types/organization';
import {
  createBuilding,
  createOrganizationInvitation,
  createUnit,
  fetchOrganizationDetail,
  listBuildingMemberships,
  listOrganizationInvitations,
  listOrganizationMemberships,
  listResidents,
  listUnits,
  revokeOrganizationInvitation,
  updateOrganizationProfile,
  updateUnitOccupancy,
} from '@/services/bms/organizationService';
import type {
  BuildingMembershipListItem,
  BuildingRoleDb,
  OrganizationDetail,
  OrganizationInvitationRecord,
  OrgMembershipListItem,
  OrgRoleDb,
  ResidentRecord,
  UnitRecord,
} from '@/services/bms/types';

function OrgManagementContent({ ctx }: { ctx: WorkspaceContextData }) {
  const { user } = useAuth();
  const { organizationId, buildingId, buildings, capabilities, reloadBuildings } = ctx;

  const [org, setOrg] = useState<OrganizationDetail | null>(null);
  const [units, setUnits] = useState<UnitRecord[]>([]);
  const [residents, setResidents] = useState<ResidentRecord[]>([]);
  const [orgMembers, setOrgMembers] = useState<OrgMembershipListItem[]>([]);
  const [buildingMembers, setBuildingMembers] = useState<BuildingMembershipListItem[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Org settings form
  const [orgName, setOrgName] = useState('');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgPhone, setOrgPhone] = useState('');
  const [orgAddress, setOrgAddress] = useState('');

  // New building form
  const [bldName, setBldName] = useState('');
  const [bldType, setBldType] = useState<BuildingType>('apartment');
  const [bldFloors, setBldFloors] = useState(1);
  const [bldUnitsCount, setBldUnitsCount] = useState(10);
  const [bldCapacity, setBldCapacity] = useState(20);
  const [bldAddress, setBldAddress] = useState('');
  const [bldCurrency, setBldCurrency] = useState('INR');
  const [creatingBuilding, setCreatingBuilding] = useState(false);
  const [buildingNotice, setBuildingNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(
    null
  );
  const creatingBuildingRef = useRef(false);

  // New unit form
  const [unitCode, setUnitCode] = useState('');
  const [unitFloor, setUnitFloor] = useState(1);
  const [unitCapacity, setUnitCapacity] = useState(1);

  // New invitation form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteScope, setInviteScope] = useState<'organization' | 'building'>('building');
  const [inviteOrgRole, setInviteOrgRole] = useState<OrgRoleDb>('building_manager');
  const [inviteBldRole, setInviteBldRole] = useState<BuildingRoleDb>('resident');
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);

  const loadAll = async () => {
    if (!organizationId) return;
    setLoading(true);
    const [orgRes, omRes, invRes] = await Promise.all([
      fetchOrganizationDetail(organizationId),
      listOrganizationMemberships(organizationId),
      listOrganizationInvitations(organizationId),
    ]);

    if (orgRes.ok && orgRes.data) {
      setOrg(orgRes.data);
      setOrgName(orgRes.data.name);
      setOrgEmail(orgRes.data.contactEmail);
      setOrgPhone(orgRes.data.contactPhone ?? '');
      setOrgAddress(orgRes.data.address ?? '');
      setBldCurrency(orgRes.data.currencyCode);
    }
    if (omRes.ok && omRes.data) setOrgMembers(omRes.data);
    if (invRes.ok && invRes.data) setInvitations(invRes.data);

    if (buildingId) {
      const [uRes, rRes, bmRes] = await Promise.all([
        listUnits(organizationId, buildingId, { page: 1, pageSize: 100 }),
        listResidents(organizationId, buildingId, { page: 1, pageSize: 100 }),
        listBuildingMemberships(organizationId, buildingId),
      ]);
      if (uRes.ok && uRes.data) setUnits(uRes.data.items);
      if (rRes.ok && rRes.data) setResidents(rRes.data.items);
      if (bmRes.ok && bmRes.data) setBuildingMembers(bmRes.data);
    } else {
      setUnits([]);
      setResidents([]);
      setBuildingMembers([]);
    }

    setLoading(false);
  };

  useEffect(() => {
    setBuildingNotice(null);
  }, [organizationId]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, buildingId]);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId) return;
    setNotice(null);
    const res = await updateOrganizationProfile(organizationId, {
      name: orgName,
      contactEmail: orgEmail,
      contactPhone: orgPhone || null,
      address: orgAddress || null,
    });
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to update organization.' });
      return;
    }
    setOrg(res.data ?? null);
    setNotice({ tone: 'ok', text: 'Organization profile updated.' });
  };

  const handleCreateBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !capabilities.canManageOrganization) return;
    if (creatingBuildingRef.current) return;

    creatingBuildingRef.current = true;
    setCreatingBuilding(true);
    setNotice(null);
    setBuildingNotice(null);

    try {
      const res = await createBuilding({
        organizationId,
        name: bldName,
        buildingType: bldType,
        floorsCount: bldFloors,
        unitsCount: bldUnitsCount,
        totalCapacity: bldCapacity,
        address: bldAddress,
        currencyCode: bldCurrency,
      });
      if (!res.ok) {
        const errorText = res.error ?? 'Failed to create building.';
        setBuildingNotice({ tone: 'err', text: errorText });
        setNotice({ tone: 'err', text: errorText });
        return;
      }
      setBldName('');
      setBldAddress('');
      const okText = `Building "${res.data?.name}" created.`;
      setBuildingNotice({ tone: 'ok', text: okText });
      setNotice({ tone: 'ok', text: okText });
      await reloadBuildings();
    } catch (err) {
      const errorText = err instanceof Error ? err.message : 'Failed to create building.';
      setBuildingNotice({ tone: 'err', text: errorText });
      setNotice({ tone: 'err', text: errorText });
    } finally {
      creatingBuildingRef.current = false;
      setCreatingBuilding(false);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !buildingId) return;
    setNotice(null);
    const res = await createUnit({
      organizationId,
      buildingId,
      unitCode,
      floorNumber: unitFloor,
      capacity: unitCapacity,
    });
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to create unit.' });
      return;
    }
    setUnitCode('');
    setNotice({ tone: 'ok', text: `Unit "${res.data?.unitCode}" added.` });
    await loadAll();
  };

  const handleToggleOccupied = async (u: UnitRecord) => {
    if (!organizationId || !buildingId) return;
    const res = await updateUnitOccupancy(organizationId, buildingId, u.id, !u.isOccupied);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Unable to update occupancy.' });
      return;
    }
    await loadAll();
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !user?.id) return;
    setNotice(null);
    setGeneratedToken(null);

    const res = await createOrganizationInvitation({
      organizationId,
      invitedByUserId: user.id,
      invitedEmail: inviteEmail,
      scope: inviteScope,
      orgRole: inviteScope === 'organization' ? inviteOrgRole : undefined,
      buildingId: inviteScope === 'building' ? buildingId ?? undefined : undefined,
      buildingRole: inviteScope === 'building' ? inviteBldRole : undefined,
    });
    if (!res.ok || !res.data) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to create invitation.' });
      return;
    }
    setInviteEmail('');
    setGeneratedToken(res.data.rawToken);
    setNotice({
      tone: 'ok',
      text: 'Invitation created. Share the one-time token below securely with the invitee.',
    });
    await loadAll();
  };

  const handleRevokeInvite = async (invId: string) => {
    if (!organizationId) return;
    const res = await revokeOrganizationInvitation(organizationId, invId);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to revoke invitation.' });
      return;
    }
    setNotice({ tone: 'ok', text: 'Invitation revoked.' });
    await loadAll();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
        Loading organization and building data...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {notice ? (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            notice.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      {/* Organization Profile & Settings */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <h2 className="text-base font-bold text-white">Organization Profile</h2>
          <p className="mt-1 text-xs text-slate-400">
            Currency: <strong>{org?.currencyCode ?? '—'}</strong> · Type:{' '}
            <strong>{org?.organizationType ?? '—'}</strong>
          </p>
          <form onSubmit={handleSaveOrg} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs text-slate-300">Organization Name</label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                disabled={!capabilities.canManageOrganization}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white disabled:opacity-60"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-300">Contact Email</label>
                <input
                  type="email"
                  value={orgEmail}
                  onChange={(e) => setOrgEmail(e.target.value)}
                  disabled={!capabilities.canManageOrganization}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Contact Phone</label>
                <input
                  type="text"
                  value={orgPhone}
                  onChange={(e) => setOrgPhone(e.target.value)}
                  disabled={!capabilities.canManageOrganization}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white disabled:opacity-60"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-300">Address</label>
              <input
                type="text"
                value={orgAddress}
                onChange={(e) => setOrgAddress(e.target.value)}
                disabled={!capabilities.canManageOrganization}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white disabled:opacity-60"
              />
            </div>
            {capabilities.canManageOrganization ? (
              <Button type="submit" size="sm">
                Save Organization Settings
              </Button>
            ) : null}
          </form>
        </Card>

        {/* Create Building */}
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Add Building</h2>
            <Building2 className="h-5 w-5 text-sky-400" />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Building type is stored independently per building (D1 enum: apartment, hostel, pg,
            gated community, student residence).
          </p>
          <form onSubmit={handleCreateBuilding} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-300">Building Name</label>
                <input
                  type="text"
                  required
                  value={bldName}
                  onChange={(e) => setBldName(e.target.value)}
                  placeholder="Tower A / North Hostel"
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Building Type</label>
                <select
                  value={bldType}
                  onChange={(e) => setBldType(e.target.value as BuildingType)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
                >
                  {BUILDING_TYPES.map((bt) => (
                    <option key={bt.id} value={bt.id}>
                      {bt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-300">Floors</label>
                <input
                  type="number"
                  min={1}
                  value={bldFloors}
                  onChange={(e) => setBldFloors(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Units</label>
                <input
                  type="number"
                  min={1}
                  value={bldUnitsCount}
                  onChange={(e) => setBldUnitsCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Capacity</label>
                <input
                  type="number"
                  min={1}
                  value={bldCapacity}
                  onChange={(e) => setBldCapacity(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-300">Address</label>
                <input
                  type="text"
                  required
                  value={bldAddress}
                  onChange={(e) => setBldAddress(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Currency (ISO)</label>
                <input
                  type="text"
                  maxLength={3}
                  value={bldCurrency}
                  onChange={(e) => setBldCurrency(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            {buildingNotice ? (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  buildingNotice.tone === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {buildingNotice.text}
              </div>
            ) : null}
            <Button
              type="submit"
              size="sm"
              disabled={!capabilities.canManageOrganization || creatingBuilding}
              leftIcon={
                creatingBuilding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined
              }
            >
              {creatingBuilding ? 'Creating Building...' : 'Create Building'}
            </Button>
          </form>
        </Card>
      </div>

      {/* Buildings Directory */}
      <Card>
        <h2 className="text-base font-bold text-white">Authorized Buildings ({buildings.length})</h2>
        {buildings.length === 0 ? (
          <EmptyState
            className="mt-4 py-6"
            icon={<Building2 className="h-5 w-5" />}
            title="No buildings in this organization yet"
            description="Create your first building above to manage units, residents, complaints, and maintenance."
          />
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {buildings.map((b) => (
              <div
                key={b.id}
                className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm text-white">{b.name}</strong>
                  <Badge tone="sky">{b.buildingType.replace('_', ' ')}</Badge>
                </div>
                <p className="mt-1 text-slate-400">{b.address}</p>
                <p className="mt-2 text-slate-500">
                  {b.floorsCount} floors · {b.unitsCount} units · Cap {b.totalCapacity} · {b.currencyCode}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Units & Residents for Selected Building */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Units & Rooms ({units.length})</h2>
            <DoorOpen className="h-5 w-5 text-cyan-400" />
          </div>
          {!buildingId ? (
            <p className="mt-3 text-xs text-slate-400">
              Select a specific building in the top bar to manage its units and rooms.
            </p>
          ) : (
            <>
              <form onSubmit={handleCreateUnit} className="mt-4 grid grid-cols-4 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Unit (e.g. A-101)"
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  className="col-span-2 rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  value={unitFloor}
                  onChange={(e) => setUnitFloor(Number(e.target.value))}
                  placeholder="Floor"
                  className="rounded-xl border border-slate-700 bg-obsidian-950 px-2 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  value={unitCapacity}
                  onChange={(e) => setUnitCapacity(Number(e.target.value))}
                  placeholder="Cap"
                  className="rounded-xl border border-slate-700 bg-obsidian-950 px-2 py-1.5 text-xs text-white"
                />
                <div className="col-span-4">
                  <Button type="submit" size="sm">
                    Add Unit
                  </Button>
                </div>
              </form>

              {units.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">No units created for this building yet.</p>
              ) : (
                <ul className="mt-4 max-h-64 divide-y divide-slate-800/80 overflow-y-auto text-xs">
                  {units.map((u) => (
                    <li key={u.id} className="flex items-center justify-between py-2">
                      <div>
                        <strong className="text-white">{u.unitCode}</strong>{' '}
                        <span className="text-slate-400">
                          · Floor {u.floorNumber} · Cap {u.capacity}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleOccupied(u)}
                        className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                      >
                        {u.isOccupied ? 'Occupied' : 'Vacant'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>

        {/* Residents & Staff Memberships */}
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Memberships & Residents</h2>
            <Users className="h-5 w-5 text-emerald-400" />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Org memberships: {orgMembers.length} · Building staff/members: {buildingMembers.length} ·
            Residents/Students: {residents.length}
          </p>

          <div className="mt-4 space-y-3 text-xs">
            <div>
              <h3 className="font-semibold text-slate-300">Organization Roles</h3>
              {orgMembers.length === 0 ? (
                <p className="mt-1 text-slate-500">No organization memberships visible.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {orgMembers.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-obsidian-950/60 px-2.5 py-1.5"
                    >
                      <span className="font-mono text-[11px] text-slate-300">{m.userId.slice(0, 8)}…</span>
                      <Badge tone="sky">{m.role}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {buildingId ? (
              <div>
                <h3 className="font-semibold text-slate-300">Building Staff & Members</h3>
                {buildingMembers.length === 0 ? (
                  <p className="mt-1 text-slate-500">No building memberships in this building yet.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {buildingMembers.map((m) => (
                      <li
                        key={m.id}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-obsidian-950/60 px-2.5 py-1.5"
                      >
                        <span className="font-mono text-[11px] text-slate-300">{m.userId.slice(0, 8)}…</span>
                        <Badge tone="emerald">{m.role}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        </Card>
      </div>

      {/* Organization Invitations (D3) */}
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">Organization & Building Invitations</h2>
            <p className="text-xs text-slate-400">
              Single-use SHA-256 hashed invitations verified via <code>accept_organization_invitation</code>.
            </p>
          </div>
          <MailPlus className="h-5 w-5 text-sky-400" />
        </div>

        <form onSubmit={handleCreateInvite} className="mt-4 grid gap-3 sm:grid-cols-4">
          <input
            type="email"
            required
            placeholder="invitee@example.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
          />
          <select
            value={inviteScope}
            onChange={(e) => setInviteScope(e.target.value as 'organization' | 'building')}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
          >
            <option value="building">Building Role</option>
            {capabilities.canManageOrganization ? (
              <option value="organization">Organization Role</option>
            ) : null}
          </select>
          {inviteScope === 'organization' ? (
            <select
              value={inviteOrgRole}
              onChange={(e) => setInviteOrgRole(e.target.value as OrgRoleDb)}
              className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
            >
              <option value="organization_owner">Organization Owner</option>
              <option value="building_manager">Building Manager (Org)</option>
              <option value="finance_manager">Finance Manager (Org)</option>
            </select>
          ) : (
            <select
              value={inviteBldRole}
              onChange={(e) => setInviteBldRole(e.target.value as BuildingRoleDb)}
              className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
            >
              <option value="building_manager">Building Manager</option>
              <option value="finance_manager">Finance Manager</option>
              <option value="security_guard">Security Guard</option>
              <option value="maintenance_staff">Maintenance Staff</option>
              <option value="resident">Resident</option>
              <option value="student">Student</option>
            </select>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={inviteScope === 'building' && !buildingId}
          >
            Create Invitation
          </Button>
        </form>

        {generatedToken ? (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              One-Time Invitation Token (copy now — only its SHA-256 hash is stored):
            </div>
            <code className="mt-1.5 block break-all rounded-lg bg-obsidian-950 px-2.5 py-2 font-mono text-[11px] text-white">
              {generatedToken}
            </code>
          </div>
        ) : null}

        {invitations.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500">No invitations issued yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-800/80 text-xs">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <strong className="text-white">{inv.invitedEmail}</strong>{' '}
                  <span className="text-slate-400">
                    · Role: {inv.orgRole ?? inv.buildingRole} · Expires{' '}
                    {new Date(inv.expiresAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={inv.status === 'accepted' ? 'emerald' : inv.status === 'pending' ? 'sky' : 'neutral'}>
                    {inv.status}
                  </Badge>
                  {inv.status === 'pending' ? (
                    <button
                      type="button"
                      onClick={() => void handleRevokeInvite(inv.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                    >
                      <Ban className="h-3 w-3" />
                      Revoke
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function OrganizationManagementPage() {
  return (
    <WorkspaceLayout
      title="Organization & Building Management"
      subtitle="Manage organization settings, independent buildings, units/rooms, memberships, and invitations."
    >
      {(ctx) => <OrgManagementContent ctx={ctx} />}
    </WorkspaceLayout>
  );
}
