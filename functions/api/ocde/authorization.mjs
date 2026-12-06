const ACTIONS = new Set(["READ_STATUS", "VIEW_AUDIT", "OWNER_ADMIN"]);

export function canAccessMerchantAction(accountRole, membershipRole, action) {
  if (!ACTIONS.has(action)) return false;
  if (accountRole === "PLATFORM_ADMIN") return true;

  switch (membershipRole) {
    case "OWNER":
      return true;
    case "MANAGER":
      return action === "READ_STATUS" || action === "VIEW_AUDIT";
    case "READ_ONLY_ADMIN":
      return action === "READ_STATUS";
    default:
      return false;
  }
}
