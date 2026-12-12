import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { BuildingDetail, OrganizationDetail, ServiceResult } from '@/services/bms/types';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const BLD_1_ID = '33333333-3333-4333-8333-333333333333';
const BLD_2_ID = '44444444-4444-4444-8444-444444444444';

const switchBuildingMock = vi.fn();
const switchOrganizationMock = vi.fn();

let mockedBuildings: BuildingDetail[] = [];

const createBuildingMock = vi.fn();
const listBuildingsMock = vi.fn();
const fetchOrganizationDetailMock = vi.fn();
const listOrganizationMembershipsMock = vi.fn();
const listOrganizationInvitationsMock = vi.fn();
const listUnitsMock = vi.fn();
const listResidentsMock = vi.fn();
const listBuildingMembershipsMock = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    isLoading: false,
    isAuthenticated: true,
    sessionExpired: false,
    isPasswordRecovery: false,
    authError: null,
    schemaSyncWarning: null,
    session: null,
    user: { id: USER_ID, email: 'owner@smartbuild.ai' },
    profile: {
      id: USER_ID,
      email: 'owner@smartbuild.ai',
      fullName: 'Org Owner',
      phone: null,
      preferredLanguage: 'en',
      isPlatformSuperAdmin: false,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    organizationMemberships: [
      {
        id: 'om-1',
        organizationId: ORG_ID,
        organizationName: 'SmartBuild Estates',
        organizationType: 'Property Management',
        role: 'organization_owner',
        isActive: true,
      },
    ],
    buildingMemberships: [],
    authorizedRoles: ['organization_owner'],
    organizations: [
      {
        organizationId: ORG_ID,
        organizationName: 'SmartBuild Estates',
        organizationType: 'Property Management',
        roles: ['organization_owner'],
      },
    ],
    activeOrganizationId: ORG_ID,
    activeBuildingId: null,
    switchOrganization: switchOrganizationMock,
    switchBuilding: switchBuildingMock,
    hasRole: () => true,
    refreshAuthorization: vi.fn(async () => {}),
    createOrganization: vi.fn(),
    acceptInvitation: vi.fn(),
    signOut: vi.fn(async () => {}),
    clearSessionExpiredNotice: vi.fn(),
  }),
}));

vi.mock('@/services/bms/organizationService', () => ({
  createBuilding: (...args: unknown[]) => createBuildingMock(...args),
  listBuildings: (...args: unknown[]) => listBuildingsMock(...args),
  fetchOrganizationDetail: (...args: unknown[]) => fetchOrganizationDetailMock(...args),
  listOrganizationMemberships: (...args: unknown[]) => listOrganizationMembershipsMock(...args),
  listOrganizationInvitations: (...args: unknown[]) => listOrganizationInvitationsMock(...args),
  listUnits: (...args: unknown[]) => listUnitsMock(...args),
  listResidents: (...args: unknown[]) => listResidentsMock(...args),
  listBuildingMemberships: (...args: unknown[]) => listBuildingMembershipsMock(...args),
  createOrganizationInvitation: vi.fn(),
  createUnit: vi.fn(),
  revokeOrganizationInvitation: vi.fn(),
  updateOrganizationProfile: vi.fn(),
  updateUnitOccupancy: vi.fn(),
}));

import { OrganizationManagementPage } from '@/features/workspace/pages/OrganizationManagementPage';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeBuilding(id: string, name: string, address: string): BuildingDetail {
  return {
    id,
    organizationId: ORG_ID,
    name,
    buildingType: 'student_residence',
    floorsCount: 5,
    unitsCount: 50,
    totalCapacity: 20,
    address,
    contactEmail: null,
    contactPhone: null,
    currencyCode: 'INR',
    isActive: true,
    createdAt: '2026-12-11T16:00:00Z',
    updatedAt: '2026-12-11T16:00:00Z',
  };
}

function fillBuildingForm(
  form: HTMLFormElement,
  values: {
    name: string;
    buildingType?: string;
    floors?: number;
    units?: number;
    capacity?: number;
    address: string;
  }
) {
  const inputs = form.querySelectorAll('input');
  const select = form.querySelector('select') as HTMLSelectElement;

  fireEvent.change(inputs[0], { target: { value: values.name } });
  if (values.buildingType) {
    fireEvent.change(select, { target: { value: values.buildingType } });
  }
  if (values.floors !== undefined) {
    fireEvent.change(inputs[1], { target: { value: String(values.floors) } });
  }
  if (values.units !== undefined) {
    fireEvent.change(inputs[2], { target: { value: String(values.units) } });
  }
  if (values.capacity !== undefined) {
    fireEvent.change(inputs[3], { target: { value: String(values.capacity) } });
  }
  fireEvent.change(inputs[4], { target: { value: values.address } });
}

describe('OrganizationManagementPage — real component duplicate-submission protection', () => {
  beforeEach(() => {
    mockedBuildings = [];
    const orgDetail: OrganizationDetail = {
      id: ORG_ID,
      name: 'SmartBuild Estates',
      organizationType: 'Property Management',
      currencyCode: 'INR',
      contactEmail: 'owner@smartbuild.ai',
      contactPhone: null,
      address: 'Bengaluru, Karnataka, India',
      isActive: true,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    fetchOrganizationDetailMock.mockResolvedValue({ ok: true, data: orgDetail });
    listBuildingsMock.mockImplementation(async () => ({
      ok: true,
      data: {
        items: [...mockedBuildings],
        total: mockedBuildings.length,
        page: 1,
        pageSize: 100,
        hasMore: false,
      },
    }));
    listOrganizationMembershipsMock.mockResolvedValue({ ok: true, data: [] });
    listOrganizationInvitationsMock.mockResolvedValue({ ok: true, data: [] });
    listUnitsMock.mockResolvedValue({
      ok: true,
      data: { items: [], total: 0, page: 1, pageSize: 100, hasMore: false },
    });
    listResidentsMock.mockResolvedValue({
      ok: true,
      data: { items: [], total: 0, page: 1, pageSize: 100, hasMore: false },
    });
    listBuildingMembershipsMock.mockResolvedValue({ ok: true, data: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('triggers createBuilding exactly once on six rapid submissions, disables button with loading label while pending, and displays success feedback', async () => {
    const deferred = createDeferred<ServiceResult<BuildingDetail>>();
    createBuildingMock.mockReturnValue(deferred.promise);

    render(
      <MemoryRouter initialEntries={['/workspace/organization']}>
        <OrganizationManagementPage />
      </MemoryRouter>
    );

    const submitButton = (await screen.findByRole('button', {
      name: 'Create Building',
    })) as HTMLButtonElement;
    const form = submitButton.closest('form') as HTMLFormElement;
    expect(form).not.toBeNull();

    fillBuildingForm(form, {
      name: 'SmartBuild Tower 1',
      buildingType: 'student_residence',
      floors: 5,
      units: 50,
      capacity: 20,
      address: 'Bengaluru, Karnataka, India',
    });

    // Trigger 6 rapid submissions synchronously via both button clicks and form submit (Enter key path)
    fireEvent.click(submitButton);
    fireEvent.click(submitButton);
    fireEvent.click(submitButton);
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.submit(form);

    // Exactly one createBuilding service invocation
    expect(createBuildingMock).toHaveBeenCalledTimes(1);
    expect(createBuildingMock).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      name: 'SmartBuild Tower 1',
      buildingType: 'student_residence',
      floorsCount: 5,
      unitsCount: 50,
      totalCapacity: 20,
      address: 'Bengaluru, Karnataka, India',
      currencyCode: 'INR',
    });

    // While pending: button is disabled and shows "Creating Building..."
    await waitFor(() => {
      expect(submitButton.disabled).toBe(true);
      expect(submitButton.textContent).toContain('Creating Building...');
    });

    // Additional submissions while disabled/in-flight are also ignored
    fireEvent.click(submitButton);
    fireEvent.submit(form);
    expect(createBuildingMock).toHaveBeenCalledTimes(1);

    // Resolve the pending creation and allow reloadBuildings() to return the single created building
    const created = makeBuilding(BLD_1_ID, 'SmartBuild Tower 1', 'Bengaluru, Karnataka, India');
    mockedBuildings = [created];
    deferred.resolve({ ok: true, data: created });

    // Button re-enables and inline success notice renders inside the building form
    await waitFor(() => {
      expect(submitButton.disabled).toBe(false);
      expect(submitButton.textContent).toContain('Create Building');
    });

    const formStatus = within(form).getByRole('status');
    expect(formStatus.textContent).toContain('Building "SmartBuild Tower 1" created.');

    // Exactly 1 building card rendered — not 6
    await waitFor(() => {
      expect(screen.getByText('Authorized Buildings (1)')).toBeTruthy();
    });
    expect(createBuildingMock).toHaveBeenCalledTimes(1);
  });

  it('releases the submission lock after a failed request (error result or rejection) and allows a subsequent valid submission to succeed', async () => {
    const failedDeferred = createDeferred<ServiceResult<BuildingDetail>>();
    createBuildingMock.mockReturnValueOnce(failedDeferred.promise);

    render(
      <MemoryRouter initialEntries={['/workspace/organization']}>
        <OrganizationManagementPage />
      </MemoryRouter>
    );

    const submitButton = (await screen.findByRole('button', {
      name: 'Create Building',
    })) as HTMLButtonElement;
    const form = submitButton.closest('form') as HTMLFormElement;

    fillBuildingForm(form, {
      name: 'SmartBuild Tower 2',
      buildingType: 'student_residence',
      floors: 5,
      units: 50,
      capacity: 20,
      address: 'Bengaluru, Karnataka, India',
    });

    // Submit first attempt (will reject)
    fireEvent.submit(form);
    expect(createBuildingMock).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(submitButton.disabled).toBe(true);
      expect(submitButton.textContent).toContain('Creating Building...');
    });

    // Reject first attempt to verify try/finally releases the mutex and displays inline error
    failedDeferred.reject(new Error('Network timeout while saving building'));

    await waitFor(() => {
      expect(submitButton.disabled).toBe(false);
      expect(submitButton.textContent).toContain('Create Building');
      expect(within(form).getByRole('status').textContent).toContain(
        'Network timeout while saving building'
      );
    });

    // Now configure retry to succeed and submit again on the same mounted component
    const retryBuilding = makeBuilding(
      BLD_2_ID,
      'SmartBuild Tower 2',
      'Bengaluru, Karnataka, India'
    );
    createBuildingMock.mockImplementationOnce(async () => {
      mockedBuildings = [retryBuilding];
      return { ok: true, data: retryBuilding };
    });

    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(createBuildingMock).toHaveBeenCalledTimes(2);
      expect(within(form).getByRole('status').textContent).toContain(
        'Building "SmartBuild Tower 2" created.'
      );
      expect(screen.getByText('Authorized Buildings (1)')).toBeTruthy();
    });

    expect(submitButton.disabled).toBe(false);
  });

  it('displays duplicate-name 23505 error in role="status", unlocks the form, and allows submitting a distinct building name', async () => {
    const duplicateDeferred = createDeferred<ServiceResult<BuildingDetail>>();
    createBuildingMock.mockReturnValueOnce(duplicateDeferred.promise);

    render(
      <MemoryRouter initialEntries={['/workspace/organization']}>
        <OrganizationManagementPage />
      </MemoryRouter>
    );

    const submitButton = (await screen.findByRole('button', {
      name: 'Create Building',
    })) as HTMLButtonElement;
    const form = submitButton.closest('form') as HTMLFormElement;

    fillBuildingForm(form, {
      name: 'SmartBuild Tower 1',
      buildingType: 'student_residence',
      floors: 5,
      units: 50,
      capacity: 20,
      address: 'Bengaluru, Karnataka, India',
    });

    fireEvent.click(submitButton);
    expect(createBuildingMock).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(submitButton.disabled).toBe(true);
      expect(submitButton.textContent).toContain('Creating Building...');
    });

    // Resolve with PostgreSQL 23505 mapped service error
    const duplicateMsg =
      "An active building named 'SmartBuild Tower 1' already exists in this organization.";
    duplicateDeferred.resolve({
      ok: false,
      code: '23505',
      error: duplicateMsg,
    });

    // Exact duplicate-name error appears in role="status" and form unlocks cleanly
    await waitFor(() => {
      expect(submitButton.disabled).toBe(false);
      expect(submitButton.textContent).toContain('Create Building');
      expect(within(form).getByRole('status').textContent).toBe(duplicateMsg);
    });

    // Update name to a distinct building name and submit again on the unlocked form
    const distinctBuilding = makeBuilding(
      BLD_2_ID,
      'SmartBuild Tower 3',
      'Bengaluru, Karnataka, India'
    );
    createBuildingMock.mockImplementationOnce(async () => {
      mockedBuildings = [distinctBuilding];
      return { ok: true, data: distinctBuilding };
    });

    fillBuildingForm(form, {
      name: 'SmartBuild Tower 3',
      address: 'Bengaluru, Karnataka, India',
    });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(createBuildingMock).toHaveBeenCalledTimes(2);
      expect(within(form).getByRole('status').textContent).toContain(
        'Building "SmartBuild Tower 3" created.'
      );
      expect(screen.getByText('Authorized Buildings (1)')).toBeTruthy();
    });

    expect(createBuildingMock).toHaveBeenNthCalledWith(2, {
      organizationId: ORG_ID,
      name: 'SmartBuild Tower 3',
      buildingType: 'student_residence',
      floorsCount: 5,
      unitsCount: 50,
      totalCapacity: 20,
      address: 'Bengaluru, Karnataka, India',
      currencyCode: 'INR',
    });
    expect(submitButton.disabled).toBe(false);
  });
});
