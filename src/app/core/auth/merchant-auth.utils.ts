const APPROVED_MERCHANT_ROLES = new Set([
  'MERCHANT_OWNER',
  'MERCHANT_ADMIN',
  'MERCHANT_MANAGER',
  'MERCHANT_STAFF',
  'STORE_MANAGER',
  'CASHIER',
  'DELIVERY_STAFF',
  'PLATFORM_ADMIN',
  'SUPER_ADMIN',
]);

/**
 * Checks whether an authenticated user belongs to an approved merchant tenant.
 * Accounts approved after registration can retain `PENDING_MERCHANT` alongside
 * `MERCHANT_OWNER`, so explicit approved roles take precedence.
 */
export function isApprovedMerchantUser(
  user: { tenantId?: string | null; roles?: unknown } | null | undefined
): boolean {
  if (!user?.tenantId) return false;

  const rawRoles = Array.isArray(user.roles) ? user.roles : [];
  const normalizedRoles = rawRoles
    .map((role) => String(role || '').trim().toUpperCase())
    .filter(Boolean);

  if (normalizedRoles.some((role) => APPROVED_MERCHANT_ROLES.has(role))) {
    return true;
  }

  return !normalizedRoles.includes('PENDING_MERCHANT');
}
