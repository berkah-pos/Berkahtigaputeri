export const LICENCE_SCOPES = Object.freeze([
  "READ_INVENTORY",
  "READ_TRANSACTIONS"
]);

const LICENCE_ID_PATTERN =
  /^BTP-LIC-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;

export function createLicenceId() {
  return "BTP-LIC-" + crypto.randomUUID().toUpperCase();
}

export function isLicenceId(value) {
  return typeof value === "string" && LICENCE_ID_PATTERN.test(value);
}

export function canReadWithLicence({ licence, merchantId, storeId, scope }) {
  return Boolean(
    licence &&
    licence.merchant_id === merchantId &&
    licence.store_id === storeId &&
    LICENCE_SCOPES.includes(scope)
  );
}
