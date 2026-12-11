import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { RoleId } from '@/types/roles';
import {
  restoreActiveSession,
  signOutSession,
  subscribeToAuthStateChanges,
} from '@/services/auth/authService';
import {
  acceptOrganizationInvitation,
  fetchUserAuthorizationState,
  hasAnyAuthorizedRole,
} from '@/services/auth/membershipService';
import {
  createOrganizationWithOwner,
  type CreateOrganizationOnboardingInput,
} from '@/services/bms/organizationService';
import type {
  AuthActionResult,
  BuildingMembershipRecord,
  OrganizationMembershipRecord,
  OrganizationSummary,
  UserProfileRecord,
} from '@/services/auth/types';

export interface AuthContextValue {
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionExpired: boolean;
  isPasswordRecovery: boolean;
  authError: string | null;
  schemaSyncWarning: string | null;
  session: Session | null;
  user: User | null;
  profile: UserProfileRecord | null;
  organizationMemberships: OrganizationMembershipRecord[];
  buildingMemberships: BuildingMembershipRecord[];
  authorizedRoles: RoleId[];
  organizations: OrganizationSummary[];
  activeOrganizationId: string | null;
  activeBuildingId: string | null;
  switchOrganization: (organizationId: string) => void;
  switchBuilding: (buildingId: string | null) => void;
  hasRole: (requiredRoles: readonly RoleId[]) => boolean;
  refreshAuthorization: () => Promise<void>;
  createOrganization: (
    input: CreateOrganizationOnboardingInput
  ) => Promise<AuthActionResult<{ organizationId: string }>>;
  acceptInvitation: (rawToken: string) => Promise<AuthActionResult<{ organizationId: string }>>;
  signOut: () => Promise<void>;
  clearSessionExpiredNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [schemaSyncWarning, setSchemaSyncWarning] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [organizationMemberships, setOrganizationMemberships] = useState<
    OrganizationMembershipRecord[]
  >([]);
  const [buildingMemberships, setBuildingMemberships] = useState<BuildingMembershipRecord[]>([]);
  const [authorizedRoles, setAuthorizedRoles] = useState<RoleId[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [activeOrganizationId, setActiveOrganizationId] = useState<string | null>(null);
  const [activeBuildingId, setActiveBuildingId] = useState<string | null>(null);

  const clearAuthorizationState = useCallback(() => {
    setProfile(null);
    setOrganizationMemberships([]);
    setBuildingMemberships([]);
    setAuthorizedRoles([]);
    setOrganizations([]);
    setActiveOrganizationId(null);
    setActiveBuildingId(null);
    setSchemaSyncWarning(null);
  }, []);

  const loadAuthorizationForUser = useCallback(
    async (userId: string) => {
      const authz = await fetchUserAuthorizationState(userId);
      setProfile(authz.profile);
      setOrganizationMemberships(authz.organizationMemberships);
      setBuildingMemberships(authz.buildingMemberships);
      setAuthorizedRoles(authz.authorizedRoles);
      setOrganizations(authz.organizations);
      setSchemaSyncWarning(authz.schemaSyncWarning);

      setActiveOrganizationId((prev) => {
        if (prev && authz.organizations.some((o) => o.organizationId === prev)) {
          return prev;
        }
        return authz.organizations.length === 1 ? authz.organizations[0].organizationId : null;
      });
    },
    []
  );

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      setIsLoading(true);
      const restored = await restoreActiveSession();
      if (!mounted) return;

      setSession(restored.session);
      setSessionExpired(restored.expired);
      setAuthError(restored.error);

      if (restored.session?.user) {
        await loadAuthorizationForUser(restored.session.user.id);
      } else {
        clearAuthorizationState();
      }
      if (mounted) setIsLoading(false);
    }

    bootstrap();

    const unsubscribe = subscribeToAuthStateChanges((event, nextSession) => {
      if (!mounted) return;

      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        setSessionExpired(false);
        setAuthError(null);
      }
      if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
        clearAuthorizationState();
        return;
      }

      if (nextSession?.user) {
        void loadAuthorizationForUser(nextSession.user.id);
      } else {
        clearAuthorizationState();
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [clearAuthorizationState, loadAuthorizationForUser]);

  const switchOrganization = useCallback(
    (organizationId: string) => {
      // Only allow switching to an organization the user genuinely belongs to
      const allowed = organizations.some((o) => o.organizationId === organizationId);
      if (!allowed) return;
      setActiveOrganizationId(organizationId);
      setActiveBuildingId(null);
    },
    [organizations]
  );

  const switchBuilding = useCallback(
    (buildingId: string | null) => {
      if (!buildingId) {
        setActiveBuildingId(null);
        return;
      }
      const hasOrgLevelAccess =
        Boolean(activeOrganizationId) &&
        organizationMemberships.some(
          (m) => m.isActive && m.organizationId === activeOrganizationId
        );
      const hasDirectBuildingMembership = buildingMemberships.some(
        (b) =>
          b.isActive &&
          b.buildingId === buildingId &&
          (!activeOrganizationId || b.organizationId === activeOrganizationId)
      );
      if (!hasOrgLevelAccess && !hasDirectBuildingMembership && !profile?.isPlatformSuperAdmin) {
        return;
      }
      setActiveBuildingId(buildingId);
    },
    [buildingMemberships, organizationMemberships, activeOrganizationId, profile]
  );

  const hasRole = useCallback(
    (requiredRoles: readonly RoleId[]) => hasAnyAuthorizedRole(authorizedRoles, requiredRoles),
    [authorizedRoles]
  );

  const refreshAuthorization = useCallback(async () => {
    if (!session?.user) return;
    await loadAuthorizationForUser(session.user.id);
  }, [session, loadAuthorizationForUser]);

  const createOrganization = useCallback(
    async (input: CreateOrganizationOnboardingInput) => {
      const result = await createOrganizationWithOwner(input);
      if (result.ok && result.data?.organizationId && session?.user) {
        await loadAuthorizationForUser(session.user.id);
        setActiveOrganizationId(result.data.organizationId);
        setActiveBuildingId(null);
      }
      return {
        ok: result.ok,
        data: result.data,
        error: result.error,
      };
    },
    [session, loadAuthorizationForUser]
  );

  const acceptInvitation = useCallback(
    async (rawToken: string) => {
      const result = await acceptOrganizationInvitation(rawToken);
      if (result.ok && session?.user) {
        await loadAuthorizationForUser(session.user.id);
        if (result.data?.organizationId) {
          setActiveOrganizationId(result.data.organizationId);
        }
      }
      return result;
    },
    [session, loadAuthorizationForUser]
  );

  const signOut = useCallback(async () => {
    const res = await signOutSession();
    if (!res.ok && res.error) {
      setAuthError(res.error);
      return;
    }
    setSession(null);
    setSessionExpired(false);
    setIsPasswordRecovery(false);
    clearAuthorizationState();
  }, [clearAuthorizationState]);

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpired(false);
    setAuthError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      isAuthenticated: Boolean(session?.user),
      sessionExpired,
      isPasswordRecovery,
      authError,
      schemaSyncWarning,
      session,
      user: session?.user ?? null,
      profile,
      organizationMemberships,
      buildingMemberships,
      authorizedRoles,
      organizations,
      activeOrganizationId,
      activeBuildingId,
      switchOrganization,
      switchBuilding,
      hasRole,
      refreshAuthorization,
      createOrganization,
      acceptInvitation,
      signOut,
      clearSessionExpiredNotice,
    }),
    [
      isLoading,
      session,
      sessionExpired,
      isPasswordRecovery,
      authError,
      schemaSyncWarning,
      profile,
      organizationMemberships,
      buildingMemberships,
      authorizedRoles,
      organizations,
      activeOrganizationId,
      activeBuildingId,
      switchOrganization,
      switchBuilding,
      hasRole,
      refreshAuthorization,
      createOrganization,
      acceptInvitation,
      signOut,
      clearSessionExpiredNotice,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an <AuthProvider>.');
  }
  return ctx;
}
