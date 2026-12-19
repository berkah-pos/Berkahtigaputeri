PRAGMA foreign_keys = ON;

ALTER TABLE email_outbox
 ADD COLUMN trial_verification_id TEXT
 REFERENCES trial_verifications(id) ON DELETE RESTRICT;

ALTER TABLE email_outbox
 ADD COLUMN template_variables_json TEXT NOT NULL DEFAULT '{}';

CREATE INDEX idx_email_outbox_trial_verification
 ON email_outbox(trial_verification_id);
