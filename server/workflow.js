import { randomBytes, randomUUID } from "node:crypto";
import { inTransaction } from "./db.js";
import { publishApplicationEvent } from "./events.js";
import { sandboxPaymentGateway } from "./payment-gateway.js";

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function normalizeFormData(fields, data, requireRequired = false) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ApiError(422, "INVALID_FORM", "Application data must be an object.");
  }

  const fieldMap = new Map(fields.map((field) => [field.key, field]));
  for (const key of Object.keys(data)) {
    if (!fieldMap.has(key)) throw new ApiError(422, "UNKNOWN_FIELD", `Unexpected form field: ${key}.`);
  }

  const normalized = {};
  for (const field of fields) {
    const rawValue = data[field.key];
    if (rawValue === undefined || rawValue === null || rawValue === "") {
      if (requireRequired && field.required) throw new ApiError(422, "REQUIRED_FIELD", `${field.label} is required.`);
      continue;
    }

    if (field.type === "number") {
      const value = typeof rawValue === "number" ? rawValue : Number(rawValue);
      if (!Number.isInteger(value) || (field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) {
        throw new ApiError(422, "INVALID_FIELD", `${field.label} must be a whole number in the allowed range.`);
      }
      normalized[field.key] = value;
      continue;
    }

    if (typeof rawValue !== "string") throw new ApiError(422, "INVALID_FIELD", `${field.label} must be text.`);
    const value = rawValue.trim();
    if (value.length > (field.maxLength || 3000)) throw new ApiError(422, "INVALID_FIELD", `${field.label} is too long.`);
    if (field.minLength && value.length < field.minLength) throw new ApiError(422, "INVALID_FIELD", `${field.label} is too short.`);
    if (field.options && !field.options.includes(value)) throw new ApiError(422, "INVALID_FIELD", `Choose a valid option for ${field.label}.`);
    if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      throw new ApiError(422, "INVALID_FIELD", `Enter a valid email address for ${field.label}.`);
    }
    if (field.type === "tel" && (!/^[+()\d.\-\s]+$/.test(value) || value.replace(/\D/g, "").length < 7)) {
      throw new ApiError(422, "INVALID_FIELD", `Enter a valid phone number for ${field.label}.`);
    }
    if (field.pattern && !new RegExp(field.pattern).test(value)) {
      throw new ApiError(422, "INVALID_FIELD", `${field.label} has an invalid format.`);
    }
    if (requireRequired && field.required && !value) throw new ApiError(422, "REQUIRED_FIELD", `${field.label} is required.`);
    if (value) normalized[field.key] = field.type === "email" ? value.toLowerCase() : value;
  }
  return normalized;
}

export async function insertApplicationEvent(connection, details) {
  const [result] = await connection.execute(
    `INSERT INTO application_events (application_id, actor_id, event_type, from_status, to_status, message, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      details.applicationId,
      details.actorId || null,
      details.type,
      details.fromStatus || null,
      details.toStatus || null,
      details.message,
      details.metadata ? JSON.stringify(details.metadata) : null,
    ],
  );
  return {
    id: result.insertId,
    applicationId: details.applicationId,
    actorId: details.actorId || null,
    type: details.type,
    fromStatus: details.fromStatus || null,
    toStatus: details.toStatus || null,
    message: details.message,
    metadata: details.metadata || null,
    createdAt: new Date().toISOString(),
  };
}

async function findAvailableOfficer(connection, role) {
  const [officers] = await connection.execute(
    `SELECT u.id
     FROM users u
     LEFT JOIN application_steps s
       ON s.assigned_officer_id = u.id AND s.state IN ('in_review', 'needs_resubmission')
     WHERE u.account_type = 'officer' AND u.officer_role = ? AND u.is_active = TRUE
     GROUP BY u.id
     ORDER BY COUNT(s.id), u.created_at, u.id
     LIMIT 1`,
    [role],
  );
  if (!officers.length) throw new ApiError(503, "NO_OFFICER_AVAILABLE", `No active officer is configured for the ${role} step.`);
  return officers[0].id;
}

function publish(events) {
  for (const event of events) publishApplicationEvent(event);
}

export async function submitApplication(applicationId, citizenId, requestedOutcome) {
  const events = [];
  const result = await inTransaction(async (connection) => {
    const [[application]] = await connection.execute(
      `SELECT a.*, s.form_fields, s.name AS service_name
       FROM applications a JOIN service_catalog s ON s.id = a.service_id
       WHERE a.id = ? AND a.citizen_id = ? FOR UPDATE`,
      [applicationId, citizenId],
    );
    if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    if (!["draft", "payment_failed"].includes(application.status)) throw new ApiError(409, "INVALID_STATE", "Only a draft or failed payment can be retried.");

    const fields = typeof application.form_fields === "string" ? JSON.parse(application.form_fields) : application.form_fields;
    const formData = typeof application.form_data === "string" ? JSON.parse(application.form_data) : application.form_data;
    const normalized = normalizeFormData(fields, formData, true);
    const gatewayResult = await sandboxPaymentGateway.processPayment({
      amountCents: application.fee_cents,
      outcome: requestedOutcome,
    });
    const [[attemptCount]] = await connection.execute(
      "SELECT COALESCE(MAX(attempt_number), 0) AS count FROM payment_attempts WHERE application_id = ?",
      [applicationId],
    );
    const attemptNumber = Number(attemptCount.count) + 1;
    await connection.execute(
      `INSERT INTO payment_attempts (id, application_id, attempt_number, amount_cents, currency, outcome, provider, provider_reference)
       VALUES (?, ?, ?, ?, 'USD', ?, ?, ?)`,
      [randomUUID(), applicationId, attemptNumber, gatewayResult.amountCents, gatewayResult.outcome, gatewayResult.provider, gatewayResult.providerReference],
    );
    await connection.execute(
      `INSERT INTO payment_records (id, application_id, amount_cents, currency, status, provider, provider_reference)
       VALUES (?, ?, ?, 'USD', ?, ?, ?)
       ON DUPLICATE KEY UPDATE amount_cents = VALUES(amount_cents), status = VALUES(status), provider = VALUES(provider), provider_reference = VALUES(provider_reference)`,
      [randomUUID(), applicationId, gatewayResult.amountCents, gatewayResult.outcome === "success" ? "paid" : "failed", gatewayResult.provider, gatewayResult.providerReference],
    );

    if (gatewayResult.outcome === "failure") {
      await connection.execute("UPDATE applications SET status = 'payment_failed' WHERE id = ?", [applicationId]);
      events.push(await insertApplicationEvent(connection, {
        applicationId,
        actorId: citizenId,
        type: "payment_failed",
        fromStatus: application.status,
        toStatus: "payment_failed",
        message: "Sandbox payment failed. The application was saved and can be retried.",
        metadata: {
          attemptNumber,
          amountCents: gatewayResult.amountCents,
          provider: gatewayResult.provider,
          providerReference: gatewayResult.providerReference,
        },
      }));
      return {
        referenceNumber: application.reference_number,
        status: "payment_failed",
        payment: {
          attemptNumber,
          amountCents: gatewayResult.amountCents,
          outcome: gatewayResult.outcome,
          provider: gatewayResult.provider,
          providerReference: gatewayResult.providerReference,
          processedAt: gatewayResult.processedAt,
        },
      };
    }

    const [[template]] = await connection.execute(
      "SELECT id FROM workflow_templates WHERE service_id = ? AND is_active = TRUE ORDER BY version DESC LIMIT 1",
      [application.service_id],
    );
    if (!template) throw new ApiError(503, "WORKFLOW_NOT_CONFIGURED", "No active workflow is configured for this service.");
    const [templateSteps] = await connection.execute(
      "SELECT id, position, title, officer_role FROM workflow_template_steps WHERE template_id = ? ORDER BY position",
      [template.id],
    );
    if (!templateSteps.length) throw new ApiError(503, "WORKFLOW_NOT_CONFIGURED", "The active workflow has no steps.");
    const firstOfficerId = await findAvailableOfficer(connection, templateSteps[0].officer_role);

    const applicationSteps = [];
    for (const [index, step] of templateSteps.entries()) {
      const stepId = randomUUID();
      applicationSteps.push({ ...step, applicationStepId: stepId });
      await connection.execute(
        `INSERT INTO application_steps (id, application_id, template_step_id, position, title, officer_role, assigned_officer_id, state, started_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
        [stepId, applicationId, step.id, step.position, step.title, step.officer_role, index === 0 ? firstOfficerId : null, index === 0 ? "in_review" : "waiting", index === 0 ? new Date() : null],
      );
    }

    await connection.execute(
      "UPDATE applications SET form_data = ?, workflow_template_id = ?, current_step_id = ?, status = 'in_review', submitted_at = CURRENT_TIMESTAMP WHERE id = ?",
      [JSON.stringify(normalized), template.id, templateSteps[0].id, applicationId],
    );
    events.push(await insertApplicationEvent(connection, {
      applicationId,
      actorId: citizenId,
      type: "payment_succeeded",
      fromStatus: application.status,
      toStatus: "in_review",
      message: gatewayResult.amountCents === 0
        ? "Sandbox payment succeeded for this no-fee service."
        : "Sandbox payment succeeded.",
      metadata: {
        attemptNumber,
        amountCents: gatewayResult.amountCents,
        provider: gatewayResult.provider,
        providerReference: gatewayResult.providerReference,
      },
    }));
    events.push(await insertApplicationEvent(connection, {
      applicationId,
      actorId: citizenId,
      type: "submitted",
      fromStatus: "draft",
      toStatus: "in_review",
      message: "Application submitted and assigned for initial review.",
      metadata: { referenceNumber: application.reference_number, feeCents: gatewayResult.amountCents },
    }));
    return {
      referenceNumber: application.reference_number,
      status: "in_review",
      currentStep: applicationSteps[0].title,
      payment: {
        attemptNumber,
        amountCents: gatewayResult.amountCents,
        outcome: gatewayResult.outcome,
        provider: gatewayResult.provider,
        providerReference: gatewayResult.providerReference,
        processedAt: gatewayResult.processedAt,
      },
    };
  });
  publish(events);
  return result;
}

export async function resubmitApplication(applicationId, citizenId, formData) {
  const events = [];
  const result = await inTransaction(async (connection) => {
    const [[application]] = await connection.execute(
      `SELECT a.*, s.form_fields FROM applications a JOIN service_catalog s ON s.id = a.service_id
       WHERE a.id = ? AND a.citizen_id = ? FOR UPDATE`,
      [applicationId, citizenId],
    );
    if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    if (application.status !== "needs_resubmission") throw new ApiError(409, "INVALID_STATE", "This application is not waiting for a resubmission.");
    const fields = typeof application.form_fields === "string" ? JSON.parse(application.form_fields) : application.form_fields;
    const normalized = normalizeFormData(fields, formData, true);
    const [[step]] = await connection.execute(
      "SELECT id, title FROM application_steps WHERE application_id = ? AND template_step_id = ? AND state = 'needs_resubmission' FOR UPDATE",
      [applicationId, application.current_step_id],
    );
    if (!step) throw new ApiError(409, "INVALID_STATE", "The current review step is unavailable.");
    await connection.execute(
      "UPDATE application_steps SET state = 'in_review', decision_note = NULL, started_at = CURRENT_TIMESTAMP WHERE id = ?",
      [step.id],
    );
    await connection.execute("UPDATE applications SET form_data = ?, status = 'in_review' WHERE id = ?", [JSON.stringify(normalized), applicationId]);
    events.push(await insertApplicationEvent(connection, {
      applicationId,
      actorId: citizenId,
      type: "resubmitted",
      fromStatus: "needs_resubmission",
      toStatus: "in_review",
      message: "Updated information submitted for continued review.",
      metadata: { step: step.title },
    }));
    return { status: "in_review", currentStep: step.title };
  });
  publish(events);
  return result;
}

export async function withdrawApplication(applicationId, citizenId, note = "") {
  const events = [];
  const result = await inTransaction(async (connection) => {
    const [[application]] = await connection.execute(
      "SELECT id, status FROM applications WHERE id = ? AND citizen_id = ? FOR UPDATE",
      [applicationId, citizenId],
    );
    if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    if (["issued", "rejected", "withdrawn"].includes(application.status)) throw new ApiError(409, "INVALID_STATE", "This application can no longer be withdrawn.");
    await connection.execute(
      "UPDATE application_steps SET state = 'skipped', completed_at = CURRENT_TIMESTAMP WHERE application_id = ? AND state IN ('in_review', 'needs_resubmission', 'waiting')",
      [applicationId],
    );
    await connection.execute("UPDATE applications SET status = 'withdrawn' WHERE id = ?", [applicationId]);
    events.push(await insertApplicationEvent(connection, {
      applicationId,
      actorId: citizenId,
      type: "withdrawn",
      fromStatus: application.status,
      toStatus: "withdrawn",
      message: note || "Application withdrawn by the applicant.",
    }));
    return { status: "withdrawn" };
  });
  publish(events);
  return result;
}

export async function decideApplication(applicationId, officer, decision, note = "") {
  const events = [];
  const result = await inTransaction(async (connection) => {
    const [[application]] = await connection.execute(
      "SELECT * FROM applications WHERE id = ? FOR UPDATE",
      [applicationId],
    );
    if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    if (application.status !== "in_review") throw new ApiError(409, "INVALID_STATE", "This application is not in active review.");
    const [[currentStep]] = await connection.execute(
      `SELECT * FROM application_steps
       WHERE application_id = ? AND template_step_id = ? AND state = 'in_review' FOR UPDATE`,
      [applicationId, application.current_step_id],
    );
    if (!currentStep || currentStep.assigned_officer_id !== officer.id || currentStep.officer_role !== officer.officer_role) {
      throw new ApiError(403, "NOT_ASSIGNED", "This application is not assigned to you.");
    }

    if (decision === "request_changes") {
      if (!note.trim()) throw new ApiError(422, "NOTE_REQUIRED", "Explain what the applicant needs to update.");
      await connection.execute(
        "UPDATE application_steps SET state = 'needs_resubmission', decision_note = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?",
        [note.trim(), currentStep.id],
      );
      await connection.execute("UPDATE applications SET status = 'needs_resubmission' WHERE id = ?", [applicationId]);
      events.push(await insertApplicationEvent(connection, {
        applicationId,
        actorId: officer.id,
        type: "changes_requested",
        fromStatus: "in_review",
        toStatus: "needs_resubmission",
        message: "The reviewing officer requested additional information.",
        metadata: { step: currentStep.title, note: note.trim() },
      }));
      return { status: "needs_resubmission" };
    }

    if (decision === "reject") {
      if (!note.trim()) throw new ApiError(422, "NOTE_REQUIRED", "A reason is required when rejecting an application.");
      await connection.execute("UPDATE application_steps SET state = 'rejected', decision_note = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?", [note.trim(), currentStep.id]);
      await connection.execute("UPDATE applications SET status = 'rejected' WHERE id = ?", [applicationId]);
      events.push(await insertApplicationEvent(connection, {
        applicationId,
        actorId: officer.id,
        type: "rejected",
        fromStatus: "in_review",
        toStatus: "rejected",
        message: "Application rejected by the reviewing officer.",
        metadata: { step: currentStep.title, note: note.trim() },
      }));
      return { status: "rejected" };
    }

    if (decision === "return_to_previous") {
      if (currentStep.position <= 1) throw new ApiError(409, "NO_PREVIOUS_STEP", "The first step cannot be returned to an earlier officer.");
      const [[previousStep]] = await connection.execute(
        "SELECT * FROM application_steps WHERE application_id = ? AND position = ? FOR UPDATE",
        [applicationId, currentStep.position - 1],
      );
      if (!previousStep) throw new ApiError(409, "INVALID_WORKFLOW", "The previous workflow step is missing.");
      let previousOfficerId = previousStep.assigned_officer_id;
      if (previousStep.state !== "approved") throw new ApiError(409, "INVALID_WORKFLOW", "Only a completed step can receive a returned application.");
      if (previousOfficerId) {
        const [[activeOfficer]] = await connection.execute("SELECT id FROM users WHERE id = ? AND is_active = TRUE", [previousOfficerId]);
        if (!activeOfficer) previousOfficerId = null;
      }
      if (!previousOfficerId) previousOfficerId = await findAvailableOfficer(connection, previousStep.officer_role);
      await connection.execute("UPDATE application_steps SET state = 'returned', decision_note = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?", [note.trim() || null, currentStep.id]);
      await connection.execute(
        "UPDATE application_steps SET state = 'in_review', assigned_officer_id = ?, decision_note = ?, started_at = CURRENT_TIMESTAMP, completed_at = NULL WHERE id = ?",
        [previousOfficerId, note.trim() || null, previousStep.id],
      );
      await connection.execute("UPDATE applications SET current_step_id = ?, status = 'in_review' WHERE id = ?", [previousStep.template_step_id, applicationId]);
      events.push(await insertApplicationEvent(connection, {
        applicationId,
        actorId: officer.id,
        type: "returned_to_previous_officer",
        fromStatus: "in_review",
        toStatus: "in_review",
        message: `Application returned to ${previousStep.title}.`,
        metadata: { fromStep: currentStep.title, toStep: previousStep.title, note: note.trim() || null },
      }));
      return { status: "in_review", currentStep: previousStep.title };
    }

    if (decision !== "approve") throw new ApiError(422, "INVALID_DECISION", "Choose a valid review decision.");
    const [[nextStep]] = await connection.execute(
      "SELECT * FROM application_steps WHERE application_id = ? AND position = ? FOR UPDATE",
      [applicationId, currentStep.position + 1],
    );
    const nextOfficerId = nextStep ? await findAvailableOfficer(connection, nextStep.officer_role) : null;
    await connection.execute("UPDATE application_steps SET state = 'approved', decision_note = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?", [note.trim() || null, currentStep.id]);

    if (nextStep) {
      await connection.execute(
        "UPDATE application_steps SET state = 'in_review', assigned_officer_id = ?, started_at = CURRENT_TIMESTAMP WHERE id = ?",
        [nextOfficerId, nextStep.id],
      );
      await connection.execute("UPDATE applications SET current_step_id = ?, status = 'in_review' WHERE id = ?", [nextStep.template_step_id, applicationId]);
      events.push(await insertApplicationEvent(connection, {
        applicationId,
        actorId: officer.id,
        type: "step_approved",
        fromStatus: "in_review",
        toStatus: "in_review",
        message: `${currentStep.title} completed; application moved to ${nextStep.title}.`,
        metadata: { completedStep: currentStep.title, nextStep: nextStep.title },
      }));
      return { status: "in_review", currentStep: nextStep.title };
    }

    await connection.execute("UPDATE applications SET status = 'issued' WHERE id = ?", [applicationId]);
    const certificateNumber = `CIV-${new Date().getUTCFullYear()}-${randomBytes(5).toString("hex").toUpperCase()}`;
    const verificationCode = randomBytes(16).toString("hex").toUpperCase();
    await connection.execute(
      "INSERT INTO certificates (id, application_id, certificate_number, verification_code, issued_by) VALUES (?, ?, ?, ?, ?)",
      [randomUUID(), applicationId, certificateNumber, verificationCode, officer.id],
    );
    events.push(await insertApplicationEvent(connection, {
      applicationId,
      actorId: officer.id,
      type: "certificate_issued",
      fromStatus: "in_review",
      toStatus: "issued",
      message: "All configured review steps are complete; a service certificate has been issued.",
      metadata: { certificateNumber },
    }));
    return { status: "issued", certificateNumber };
  });
  publish(events);
  return result;
}