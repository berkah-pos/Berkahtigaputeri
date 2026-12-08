-- A Licence ID is the licence. No purchase record, second secret or activation challenge.
-- The ID hash is stored; the original ID is returned once to the Application Owner.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ocde_licences (
  licence_id_hash TEXT PRIMARY KEY NOT NULL
    CHECK (
      length(licence_id_hash) = 43
      AND licence_id_hash NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
  merchant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  issued_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  issued_at_epoch_ms INTEGER NOT NULL CHECK (issued_at_epoch_ms > 0),
  FOREIGN KEY (merchant_id, store_id)
    REFERENCES ocde_stores(merchant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS index_ocde_licences_store
  ON ocde_licences(merchant_id, store_id);

CREATE TRIGGER IF NOT EXISTS ocde_licence_requires_application_owner
BEFORE INSERT ON ocde_licences
FOR EACH ROW
WHEN
  NOT EXISTS (
    SELECT 1 FROM ocde_admin_users admin
    WHERE admin.id = NEW.issued_by_admin_id
      AND admin.role = 'PLATFORM_ADMIN'
      AND admin.status = 'ACTIVE'
  )
  OR NOT EXISTS (
    SELECT 1
    FROM ocde_stores store
    JOIN ocde_merchants merchant ON merchant.id = store.merchant_id
    WHERE store.id = NEW.store_id
      AND store.merchant_id = NEW.merchant_id
      AND store.status = 'ACTIVE'
      AND merchant.status = 'ACTIVE'
  )
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_APPLICATION_OWNER_OR_STORE_REQUIRED');
END;
