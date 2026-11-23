ALTER TABLE applications
  MODIFY status ENUM('draft', 'payment_failed', 'in_review', 'needs_resubmission', 'issued', 'rejected', 'withdrawn') NOT NULL DEFAULT 'draft';

CREATE TABLE IF NOT EXISTS payment_attempts (
  id CHAR(36) PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  attempt_number INT UNSIGNED NOT NULL,
  amount_cents INT UNSIGNED NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  outcome ENUM('success', 'failure') NOT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT 'sandbox-proxy',
  provider_reference VARCHAR(160) NOT NULL UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payment_attempt_number (application_id, attempt_number),
  INDEX idx_payment_attempt_history (application_id, created_at),
  CONSTRAINT fk_payment_attempt_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);