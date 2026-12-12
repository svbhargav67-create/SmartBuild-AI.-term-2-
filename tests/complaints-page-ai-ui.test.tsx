import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { BuildingDetail, ComplaintRecord } from '@/services/bms/types';
import type { ComplaintAiAnalysisResult } from '@/services/bms/complaintService';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const BLD_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CMP_ID = '55555555-5555-4555-8555-555555555555';

const analyzeComplaintWithHostedAiMock = vi.fn();
const listComplaintsMock = vi.fn();
const listResolutionFeedbackMock = vi.fn();
const listBuildingsMock = vi.fn();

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
    activeBuildingId: BLD_ID,
    switchOrganization: vi.fn(),
    switchBuilding: vi.fn(),
    hasRole: () => true,
    refreshAuthorization: vi.fn(async () => {}),
    createOrganization: vi.fn(),
    acceptInvitation: vi.fn(),
    signOut: vi.fn(async () => {}),
    clearSessionExpiredNotice: vi.fn(),
  }),
}));

vi.mock('@/services/bms/organizationService', () => ({
  listBuildings: (...args: unknown[]) => listBuildingsMock(...args),
}));

vi.mock('@/services/bms/complaintService', () => ({
  analyzeComplaintWithHostedAi: (...args: unknown[]) => analyzeComplaintWithHostedAiMock(...args),
  createComplaint: vi.fn(),
  listComplaints: (...args: unknown[]) => listComplaintsMock(...args),
  listResolutionFeedback: (...args: unknown[]) => listResolutionFeedbackMock(...args),
  submitResolutionFeedback: vi.fn(),
  updateComplaint: vi.fn(),
  uploadComplaintEvidence: vi.fn(),
  verifyResolutionFeedbackRpc: vi.fn(),
}));

import { ComplaintsPage } from '@/features/workspace/pages/ComplaintsPage';

describe('ComplaintsPage — same-language AI analysis & Priority/Escalation badge separation', () => {
  beforeEach(() => {
    const bld: BuildingDetail = {
      id: BLD_ID,
      organizationId: ORG_ID,
      name: 'SmartBuild Tower 1',
      buildingType: 'student_residence',
      floorsCount: 5,
      unitsCount: 50,
      totalCapacity: 20,
      address: 'Bengaluru, Karnataka, India',
      contactEmail: null,
      contactPhone: null,
      currencyCode: 'INR',
      isActive: true,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const kannadaComplaint: ComplaintRecord = {
      id: CMP_ID,
      complaintCode: 'CMP-KN-001',
      organizationId: ORG_ID,
      buildingId: BLD_ID,
      unitId: null,
      residentId: null,
      submittedByUserId: USER_ID,
      inputModality: 'text',
      language: 'en', // Stored as default profile language, but text is Kannada
      title: 'ಲಿಫ್ಟ್ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ',
      description: 'ಎರಡನೇ ಮಹಡಿಯಲ್ಲಿ ಲಿಫ್ಟ್ ಬಾಗಿಲು ಮುಚ್ಚುತ್ತಿಲ್ಲ',
      area: 'Floor 2',
      category: 'lift_elevator',
      urgency: 'high',
      status: 'pending',
      residentConfirmed: false,
      resolvedAt: null,
      closedAt: null,
      createdAt: '2026-12-12T02:00:00Z',
      updatedAt: '2026-12-12T02:00:00Z',
    };

    listBuildingsMock.mockResolvedValue({
      ok: true,
      data: { items: [bld], total: 1, page: 1, pageSize: 100, hasMore: false },
    });
    listComplaintsMock.mockResolvedValue({
      ok: true,
      data: { items: [kannadaComplaint], total: 1, page: 1, pageSize: 50, hasMore: false },
    });
    listResolutionFeedbackMock.mockResolvedValue({ ok: true, data: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('passes detected Kannada language and separates Priority: HIGH and Escalation Required cleanly in the DOM', async () => {
    const kannadaResult: ComplaintAiAnalysisResult = {
      category: 'lift_elevator',
      priority: 'HIGH',
      urgency: 'high',
      summary: 'ಎರಡನೇ ಮಹಡಿಯಲ್ಲಿ ಲಿಫ್ಟ್ ಬಾಗಿಲು ಸಿಲುಕಿಕೊಂಡಿದೆ.',
      recommendedActions: ['ತಕ್ಷಣ ಲಿಫ್ಟ್ ತಂತ್ರಜ್ಞರನ್ನು ಕರೆಸಿ.'],
      escalationRequired: true,
      escalationReason: 'ಸುರಕ್ಷತಾ ಅಪಾಯವಿರುವುದರಿಂದ ತುರ್ತು ಗಮನ ಅಗತ್ಯ.',
      explanation: 'ಲಿಫ್ಟ್ ದೋಷವು ಹೆಚ್ಚಿನ ಆದ್ಯತೆಯ ಸಮಸ್ಯೆಯಾಗಿದೆ.',
      inferenceSource: 'adaption_model',
      modelIdentifier: 'gemma-4-26b-a4b-it',
      inferenceLabel: 'Live Adaption AI (gemma-4-26b-a4b-it)',
      fallbackTriggered: false,
      fallbackReason: null,
    };

    analyzeComplaintWithHostedAiMock.mockResolvedValue(kannadaResult);

    const { container } = render(
      <MemoryRouter initialEntries={['/workspace/complaints']}>
        <ComplaintsPage />
      </MemoryRouter>
    );

    const aiAnalyzeBtn = await screen.findByRole('button', { name: 'AI Analyze' });
    fireEvent.click(aiAnalyzeBtn);

    await waitFor(() => {
      expect(analyzeComplaintWithHostedAiMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText(kannadaResult.summary)).toBeTruthy();
      expect(screen.getByText(kannadaResult.explanation)).toBeTruthy();
      expect(screen.getByText(kannadaResult.escalationReason!)).toBeTruthy();
    });

    // Detected language passed to service must be 'kn', not default 'en'
    expect(analyzeComplaintWithHostedAiMock).toHaveBeenCalledWith(
      expect.objectContaining({
        language: 'kn',
        title: 'ಲಿಫ್ಟ್ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ',
      })
    );

    // Priority: HIGH and Escalation Required must NOT be concatenated together
    const fullText = container.textContent ?? '';
    expect(fullText).not.toContain('Priority: HIGHEscalation Required');
    expect(fullText).toContain('Priority: HIGH · Escalation Required');
  });
});
