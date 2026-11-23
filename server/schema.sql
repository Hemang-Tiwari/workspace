CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  account_type ENUM('citizen', 'officer', 'admin') NOT NULL DEFAULT 'citizen',
  officer_role VARCHAR(80) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role_active (account_type, officer_role, is_active)
);

CREATE TABLE IF NOT EXISTS service_catalog (
  id CHAR(36) PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(140) NOT NULL,
  description TEXT NOT NULL,
  form_fields JSON NOT NULL,
  fee_cents INT UNSIGNED NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS workflow_templates (
  id CHAR(36) PRIMARY KEY,
  service_id CHAR(36) NOT NULL,
  version INT UNSIGNED NOT NULL,
  name VARCHAR(140) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_workflow_service_version (service_id, version),
  INDEX idx_workflow_active (service_id, is_active),
  CONSTRAINT fk_workflow_service FOREIGN KEY (service_id) REFERENCES service_catalog(id)
);

CREATE TABLE IF NOT EXISTS workflow_template_steps (
  id CHAR(36) PRIMARY KEY,
  template_id CHAR(36) NOT NULL,
  position INT UNSIGNED NOT NULL,
  title VARCHAR(140) NOT NULL,
  officer_role VARCHAR(80) NOT NULL,
  guidance TEXT NULL,
  UNIQUE KEY uq_template_position (template_id, position),
  CONSTRAINT fk_template_step_template FOREIGN KEY (template_id) REFERENCES workflow_templates(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS applications (
  id CHAR(36) PRIMARY KEY,
  reference_number VARCHAR(40) NOT NULL UNIQUE,
  citizen_id CHAR(36) NOT NULL,
  service_id CHAR(36) NOT NULL,
  workflow_template_id CHAR(36) NULL,
  current_step_id CHAR(36) NULL,
  status ENUM('draft', 'in_review', 'needs_resubmission', 'issued', 'rejected', 'withdrawn') NOT NULL DEFAULT 'draft',
  form_data JSON NOT NULL,
  fee_cents INT UNSIGNED NOT NULL DEFAULT 0,
  submitted_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_applications_citizen (citizen_id, created_at),
  INDEX idx_applications_status (status, updated_at),
  CONSTRAINT fk_application_citizen FOREIGN KEY (citizen_id) REFERENCES users(id),
  CONSTRAINT fk_application_service FOREIGN KEY (service_id) REFERENCES service_catalog(id),
  CONSTRAINT fk_application_template FOREIGN KEY (workflow_template_id) REFERENCES workflow_templates(id),
  CONSTRAINT fk_application_current_step FOREIGN KEY (current_step_id) REFERENCES workflow_template_steps(id)
);

CREATE TABLE IF NOT EXISTS application_steps (
  id CHAR(36) PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  template_step_id CHAR(36) NOT NULL,
  position INT UNSIGNED NOT NULL,
  title VARCHAR(140) NOT NULL,
  officer_role VARCHAR(80) NOT NULL,
  assigned_officer_id CHAR(36) NULL,
  state ENUM('waiting', 'in_review', 'needs_resubmission', 'approved', 'rejected', 'returned', 'skipped') NOT NULL DEFAULT 'waiting',
  decision_note TEXT NULL,
  started_at TIMESTAMP NULL,
  completed_at TIMESTAMP NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_application_step_position (application_id, position),
  INDEX idx_officer_work (assigned_officer_id, state),
  CONSTRAINT fk_application_step_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  CONSTRAINT fk_application_step_template_step FOREIGN KEY (template_step_id) REFERENCES workflow_template_steps(id),
  CONSTRAINT fk_application_step_officer FOREIGN KEY (assigned_officer_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS application_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  actor_id CHAR(36) NULL,
  event_type VARCHAR(60) NOT NULL,
  from_status VARCHAR(40) NULL,
  to_status VARCHAR(40) NULL,
  message VARCHAR(500) NOT NULL,
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_application_events (application_id, id),
  CONSTRAINT fk_application_event_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  CONSTRAINT fk_application_event_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payment_records (
  id CHAR(36) PRIMARY KEY,
  application_id CHAR(36) NOT NULL UNIQUE,
  amount_cents INT UNSIGNED NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status ENUM('waived', 'pending', 'paid', 'failed', 'refunded') NOT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT 'zero-fee',
  provider_reference VARCHAR(160) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS certificates (
  id CHAR(36) PRIMARY KEY,
  application_id CHAR(36) NOT NULL UNIQUE,
  certificate_number VARCHAR(50) NOT NULL UNIQUE,
  verification_code CHAR(32) NOT NULL UNIQUE,
  issued_by CHAR(36) NULL,
  issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_certificate_application FOREIGN KEY (application_id) REFERENCES applications(id),
  CONSTRAINT fk_certificate_officer FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL
);

INSERT IGNORE INTO schema_migrations (version) VALUES ('001_initial_civic_workflow');