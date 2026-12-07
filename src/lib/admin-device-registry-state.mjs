const DEVICE_STATUSES = Object.freeze({
  PENDING_APPROVAL: Object.freeze({ label: "Diklaim — menunggu persetujuan Owner", className: "pending", canRename: true }),
  APPROVED: Object.freeze({ label: "Disetujui", className: "approved", canRename: true }),
  SUSPENDED: Object.freeze({ label: "Ditangguhkan", className: "suspended", canRename: true }),
  REVOKED: Object.freeze({ label: "Dicabut permanen", className: "revoked", canRename: false }),
  DENIED: Object.freeze({ label: "Pendaftaran ditolak", className: "denied", canRename: false }),
  EXPIRED: Object.freeze({ label: "Pendaftaran kedaluwarsa", className: "expired", canRename: false })
});

const DEVICE_ROLES = Object.freeze({
  INVENTORY_AUTHORITY: "Inventory Authority",
  POS_REPLICA: "POS Replica"
});

const KEY_ROTATION_STATUSES = Object.freeze({
  CHALLENGE_ISSUED: Object.freeze({ label: "Tantangan rotasi diterbitkan — menunggu bukti terminal", canDecide: false }),
  PENDING_OWNER_APPROVAL: Object.freeze({ label: "Menunggu persetujuan Owner", canDecide: true }),
  OWNER_APPROVED: Object.freeze({ label: "Disetujui Owner — menunggu tahap aktivasi", canDecide: false }),
  PREPARED: Object.freeze({ label: "Disiapkan — menunggu aktivasi terminal", canDecide: false }),
  ACTIVATED: Object.freeze({ label: "Rotasi selesai dan aktif", canDecide: false }),
  DENIED: Object.freeze({ label: "Rotasi ditolak Owner", canDecide: false }),
  EXPIRED: Object.freeze({ label: "Permintaan rotasi kedaluwarsa", canDecide: false }),
  CANCELLED: Object.freeze({ label: "Permintaan rotasi dibatalkan", canDecide: false })
});

export function deviceStatusPresentation(status) {
  const presentation = typeof status === "string" && Object.hasOwn(DEVICE_STATUSES, status)
    ? DEVICE_STATUSES[status]
    : null;
  return presentation
    ? { ...presentation, known: true }
    : { label: "Status tidak dikenali — tindakan dinonaktifkan", className: "", known: false, canRename: false };
}

export function deviceRolePresentation(role) {
  const label = typeof role === "string" && Object.hasOwn(DEVICE_ROLES, role)
    ? DEVICE_ROLES[role]
    : null;
  return label
    ? { label, known: true }
    : { label: "Peran tidak dikenali — tindakan dinonaktifkan", known: false };
}

export function keyRotationStatusPresentation(status) {
  const presentation = typeof status === "string" && Object.hasOwn(KEY_ROTATION_STATUSES, status)
    ? KEY_ROTATION_STATUSES[status]
    : null;
  return presentation
    ? { ...presentation, known: true }
    : { label: "Status rotasi tidak dikenali — tindakan dinonaktifkan", known: false, canDecide: false };
}

export class DeviceRegistryUiState {
  constructor() {
    this._contextVersion = 0;
    this._invitation = null;
  }

  get contextVersion() {
    return this._contextVersion;
  }

  get invitationId() {
    return this._invitation?.id ?? null;
  }

  get invitationExpiry() {
    return this._invitation?.expiresAtEpochMillis ?? 0;
  }

  beginContextChange() {
    this._contextVersion += 1;
    this.clearInvitation();
    return this._contextVersion;
  }

  isCurrentContext(version) {
    return Number.isSafeInteger(version) && version === this._contextVersion;
  }

  setInvitation(id, expiresAtEpochMillis) {
    if (typeof id !== "string" || id.length === 0 ||
        !Number.isSafeInteger(expiresAtEpochMillis) || expiresAtEpochMillis <= 0) {
      throw new TypeError("Invitation state is invalid.");
    }
    this._invitation = { id, expiresAtEpochMillis };
  }

  isInvitationExpired(nowEpochMillis = Date.now()) {
    return Boolean(this._invitation && nowEpochMillis >= this._invitation.expiresAtEpochMillis);
  }

  expireInvitation(nowEpochMillis = Date.now()) {
    if (!this.isInvitationExpired(nowEpochMillis)) return false;
    this.clearInvitation();
    return true;
  }

  clearInvitation() {
    this._invitation = null;
  }
}
