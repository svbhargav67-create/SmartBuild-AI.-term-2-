import type { BuildingType } from '../../../types/organization.ts';
import type { RoleId } from '../../../types/roles.ts';
import type {
  ComplaintCategory,
  ComplaintPriority,
  SupportedLanguageCode,
} from '../../../types/ai.ts';
import type { AdaptiveContext } from '../../../types/intelligence.ts';

export class EngineValidationError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = 'EngineValidationError';
    this.field = field;
  }
}

export class EngineAuthorizationError extends Error {
  readonly role: RoleId;
  readonly action: string;

  constructor(role: RoleId, action: string, message: string) {
    super(message);
    this.name = 'EngineAuthorizationError';
    this.role = role;
    this.action = action;
  }
}

export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantIsolationError';
  }
}

export const VALID_BUILDING_TYPES: ReadonlySet<BuildingType> = new Set([
  'apartment',
  'hostel',
  'pg',
  'gated_community',
  'student_residence',
]);

export const VALID_ROLES: ReadonlySet<RoleId> = new Set([
  'platform_super_admin',
  'organization_owner',
  'building_manager',
  'finance_manager',
  'security_guard',
  'maintenance_staff',
  'resident',
  'student',
]);

export const VALID_LANGUAGES: ReadonlySet<SupportedLanguageCode> = new Set([
  'en',
  'kn',
  'hi',
  'ta',
  'te',
]);

export const VALID_CATEGORIES: ReadonlySet<ComplaintCategory> = new Set([
  'plumbing',
  'electrical',
  'lift_elevator',
  'cleaning',
  'water_supply',
  'internet_wifi',
  'security',
  'other',
]);

export const VALID_PRIORITIES: ReadonlySet<ComplaintPriority> = new Set([
  'low',
  'medium',
  'high',
  'emergency',
]);

/**
 * Validates that an AdaptiveContext carries explicit, non-empty tenant, building,
 * buildingType, userRole, and language identifiers. Never silently defaults values.
 */
export function assertValidAdaptiveContext(context: AdaptiveContext): void {
  if (!context || typeof context !== 'object') {
    throw new EngineValidationError('context', 'AdaptiveContext is required.');
  }
  if (!context.organizationId || !context.organizationId.trim()) {
    throw new EngineValidationError('organizationId', 'organizationId must be a non-empty string.');
  }
  if (!context.buildingId || !context.buildingId.trim()) {
    throw new EngineValidationError('buildingId', 'buildingId must be a non-empty string.');
  }
  if (!context.buildingName || !context.buildingName.trim()) {
    throw new EngineValidationError('buildingName', 'buildingName must be a non-empty string.');
  }
  if (!VALID_BUILDING_TYPES.has(context.buildingType)) {
    throw new EngineValidationError(
      'buildingType',
      `Invalid buildingType "${String(context.buildingType)}". Must be explicitly selected.`
    );
  }
  if (!VALID_ROLES.has(context.userRole)) {
    throw new EngineValidationError(
      'userRole',
      `Invalid userRole "${String(context.userRole)}".`
    );
  }
  if (!VALID_LANGUAGES.has(context.language)) {
    throw new EngineValidationError(
      'language',
      `Unsupported language "${String(context.language)}".`
    );
  }
  if (!context.capturedAt || Number.isNaN(Date.parse(context.capturedAt))) {
    throw new EngineValidationError('capturedAt', 'capturedAt must be a valid ISO-8601 timestamp.');
  }
}

export interface TenantScopedRecord {
  organizationId: string;
  buildingId: string;
}

/**
 * Enforces strict organization and building isolation.
 * Only returns records that match the active context's organizationId and buildingId.
 */
export function filterByBuildingIsolation<T extends TenantScopedRecord>(
  records: readonly T[],
  context: Pick<AdaptiveContext, 'organizationId' | 'buildingId'>
): T[] {
  return records.filter(
    (record) =>
      record.organizationId === context.organizationId &&
      record.buildingId === context.buildingId
  );
}

/**
 * Asserts that a target record belongs to the same organization and building as the actor context.
 */
export function assertSameBuildingScope(
  actorContext: Pick<AdaptiveContext, 'organizationId' | 'buildingId'>,
  targetScope: TenantScopedRecord
): void {
  if (
    actorContext.organizationId !== targetScope.organizationId ||
    actorContext.buildingId !== targetScope.buildingId
  ) {
    throw new TenantIsolationError(
      'Cross-organization or cross-building access is prohibited.'
    );
  }
}

export function createDeterministicId(prefix: string, seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `${prefix}-${hex}`;
}
