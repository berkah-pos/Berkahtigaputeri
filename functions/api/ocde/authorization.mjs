const PLATFORM_ADMIN_ACTIONS = new Set(["READ_STATUS", "VIEW_AUDIT", "OWNER_ADMIN"]);
const TENANT_DATA_READ_ACTIONS = new Set(["READ_INVENTORY", "READ_TRANSACTIONS"]);
const ACTIONS = new Set([...PLATFORM_ADMIN_ACTIONS, ...TENANT_DATA_READ_ACTIONS]);

/**
 * Store Owner and Store Manager are tenant readers, not control-plane admins.
 * Their only capabilities are the two operational read scopes. The Application
 * Owner is represented by the PLATFORM_ADMIN account role and owns platform
 * administration, not tenant operational data access.
 */
export function canAccessMerchantAction(accountRole, membershipRole, action) {
  if (!ACTIONS.has(action)) return false;

  if (accountRole === "PLATFORM_ADMIN") {
    return PLATFORM_ADMIN_ACTIONS.has(action);
  }

  if (accountRole !== "OWNER" ||
      (membershipRole !== "OWNER" && membershipRole !== "MANAGER")) {
    return false;
  }

  return TENANT_DATA_READ_ACTIONS.has(action);
}

/** Restricted human accounts must be bound to exactly one merchant tenant. */
export function hasSingleTenantMembership(membershipCount) {
  return Number.isSafeInteger(membershipCount) && membershipCount === 1;
}
