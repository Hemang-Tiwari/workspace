import { randomBytes, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import jwt from "jsonwebtoken";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { config } from "./config.js";
import { pool, inTransaction } from "./db.js";
import { subscribeToApplication } from "./events.js";
import {
  ApiError,
  decideApplication,
  insertApplicationEvent,
  normalizeFormData,
  resubmitApplication,
  submitApplication,
  withdrawApplication,
} from "./workflow.js";

const app = express();
const api = express.Router();
const sessionCookie = "civic_session";
const proxyPrefix = "/proxy/8446";
const cookieOptions = {
  httpOnly: true,
  secure: config.cookieSecure,
  sameSite: "lax",
  path: "/",
};

app.set("trust proxy", 1);
app.use(helmet({ crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.use((req, _res, next) => {
  if (req.url === proxyPrefix || req.url.startsWith(`${proxyPrefix}/`)) {
    req.url = req.url.slice(proxyPrefix.length) || "/";
  }
  next();
});

function parseBody(schema, body) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message || "Invalid request body.";
    throw new ApiError(422, "INVALID_REQUEST", message);
  }
  return parsed.data;
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    accountType: user.account_type,
    officerRole: user.officer_role,
  };
}

function setSessionCookie(response, userId) {
  const token = jwt.sign({ sub: userId }, config.authSecret, { expiresIn: "8h", issuer: "civic-services" });
  response.cookie(sessionCookie, token, { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
}

async function authenticate(req, _res, next) {
  try {
    const token = req.cookies[sessionCookie];
    if (!token) throw new ApiError(401, "AUTH_REQUIRED", "Sign in to continue.");
    let payload;
    try {
      payload = jwt.verify(token, config.authSecret, { issuer: "civic-services" });
    } catch {
      throw new ApiError(401, "SESSION_EXPIRED", "Your session has expired. Sign in again.");
    }
    const [[user]] = await pool.execute(
      "SELECT id, email, display_name, account_type, officer_role, is_active FROM users WHERE id = ?",
      [payload.sub],
    );
    if (!user || !user.is_active) throw new ApiError(401, "ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function requireAccountType(...types) {
  return (req, _res, next) => {
    if (!types.includes(req.user.account_type)) return next(new ApiError(403, "FORBIDDEN", "Your account cannot perform this action."));
    next();
  };
}

function parseJson(value) {
  return typeof value === "string" ? JSON.parse(value) : value;
}

function newReferenceNumber() {
  return `CIV-${new Date().getUTCFullYear()}-${randomBytes(5).toString("hex").toUpperCase()}`;
}

async function findAccessibleApplication(applicationId, user) {
  const [[application]] = await pool.execute(
    `SELECT a.id, a.reference_number, a.citizen_id, a.service_id, a.workflow_template_id, a.current_step_id,
            a.status, a.form_data, a.fee_cents, a.submitted_at, a.created_at, a.updated_at,
            s.slug AS service_slug, s.name AS service_name, s.form_fields,
            current_step.title AS current_step_title, payment.status AS payment_status,
            certificate.certificate_number
     FROM applications a
     JOIN service_catalog s ON s.id = a.service_id
     LEFT JOIN workflow_template_steps current_step ON current_step.id = a.current_step_id
     LEFT JOIN payment_records payment ON payment.application_id = a.id
     LEFT JOIN certificates certificate ON certificate.application_id = a.id
     WHERE a.id = ? AND (
       a.citizen_id = ? OR ? = 'admin' OR EXISTS (
         SELECT 1 FROM application_steps assigned
         WHERE assigned.application_id = a.id AND assigned.assigned_officer_id = ?
       )
     )`,
    [applicationId, user.id, user.account_type, user.id],
  );
  return application;
}

const signUpLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false });
const signInLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false });

api.get("/health", async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok", database: "connected" });
});

api.get("/services", async (_req, res) => {
  const [services] = await pool.execute(
    "SELECT id, slug, name, description, form_fields, fee_cents FROM service_catalog WHERE is_active = TRUE ORDER BY name",
  );
  res.json(services.map((service) => ({
    id: service.id,
    slug: service.slug,
    name: service.name,
    description: service.description,
    fields: parseJson(service.form_fields),
    feeCents: service.fee_cents,
  })));
});

api.post("/auth/register", signUpLimit, async (req, res) => {
  const input = parseBody(z.object({
    displayName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(200).refine((value) => Buffer.byteLength(value) <= 72, "Password must be at most 72 bytes."),
  }), req.body);
  const email = input.email.toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, 12);
  const userId = randomUUID();
  try {
    await pool.execute(
      "INSERT INTO users (id, email, display_name, password_hash, account_type) VALUES (?, ?, ?, ?, 'citizen')",
      [userId, email, input.displayName, passwordHash],
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw new ApiError(409, "EMAIL_IN_USE", "An account with this email already exists.");
    throw error;
  }
  const [[user]] = await pool.execute("SELECT id, email, display_name, account_type, officer_role FROM users WHERE id = ?", [userId]);
  setSessionCookie(res, userId);
  res.status(201).json({ user: publicUser(user) });
});

api.post("/auth/login", signInLimit, async (req, res) => {
  const input = parseBody(z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(200),
  }), req.body);
  const [[user]] = await pool.execute(
    "SELECT id, email, display_name, password_hash, account_type, officer_role, is_active FROM users WHERE email = ?",
    [input.email.toLowerCase()],
  );
  if (!user || !user.is_active || !(await bcrypt.compare(input.password, user.password_hash))) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
  }
  setSessionCookie(res, user.id);
  res.json({ user: publicUser(user) });
});

api.post("/auth/logout", (_req, res) => {
  res.clearCookie(sessionCookie, cookieOptions);
  res.status(204).end();
});

api.get("/auth/me", authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

api.get("/applications", authenticate, async (req, res) => {
  let where = "";
  const values = [];
  if (req.user.account_type === "citizen") {
    where = "WHERE a.citizen_id = ?";
    values.push(req.user.id);
  } else if (req.user.account_type === "officer") {
    where = `WHERE EXISTS (
      SELECT 1 FROM application_steps active_step
      WHERE active_step.application_id = a.id AND active_step.assigned_officer_id = ? AND active_step.state = 'in_review'
    )`;
    values.push(req.user.id);
  }
  const [applications] = await pool.execute(
    `SELECT a.id, a.reference_number, a.status, a.fee_cents, a.created_at, a.updated_at, a.submitted_at,
            s.slug AS service_slug, s.name AS service_name, step.title AS current_step_title,
            payment.status AS payment_status, certificate.certificate_number
     FROM applications a
     JOIN service_catalog s ON s.id = a.service_id
     LEFT JOIN workflow_template_steps step ON step.id = a.current_step_id
     LEFT JOIN payment_records payment ON payment.application_id = a.id
     LEFT JOIN certificates certificate ON certificate.application_id = a.id
     ${where}
     ORDER BY a.updated_at DESC LIMIT 100`,
    values,
  );
  res.json({ applications });
});

api.post("/applications", authenticate, requireAccountType("citizen"), async (req, res) => {
  const input = parseBody(z.object({ serviceSlug: z.string().min(1).max(80), formData: z.record(z.string(), z.unknown()).default({}) }), req.body);
  const [[service]] = await pool.execute(
    "SELECT id, form_fields, fee_cents FROM service_catalog WHERE slug = ? AND is_active = TRUE",
    [input.serviceSlug],
  );
  if (!service) throw new ApiError(404, "SERVICE_NOT_FOUND", "The selected service is unavailable.");
  const fields = parseJson(service.form_fields);
  const formData = normalizeFormData(fields, input.formData);
  const applicationId = randomUUID();
  const referenceNumber = newReferenceNumber();
  const event = await inTransaction(async (connection) => {
    await connection.execute(
      `INSERT INTO applications (id, reference_number, citizen_id, service_id, status, form_data, fee_cents)
       VALUES (?, ?, ?, ?, 'draft', ?, ?)`,
      [applicationId, referenceNumber, req.user.id, service.id, JSON.stringify(formData), service.fee_cents],
    );
    return insertApplicationEvent(connection, {
      applicationId,
      actorId: req.user.id,
      type: "draft_created",
      toStatus: "draft",
      message: "Application draft created.",
    });
  });
  res.status(201).json({ id: applicationId, referenceNumber, status: "draft", event });
});

api.get("/applications/:id", authenticate, async (req, res) => {
  const application = await findAccessibleApplication(req.params.id, req.user);
  if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
  const [steps] = await pool.execute(
    `SELECT step.id, step.position, step.title, step.officer_role, step.state, step.decision_note,
            officer.display_name AS officer_name, step.started_at, step.completed_at
     FROM application_steps step LEFT JOIN users officer ON officer.id = step.assigned_officer_id
     WHERE step.application_id = ? ORDER BY step.position`,
    [application.id],
  );
  const [events] = await pool.execute(
    `SELECT event.id, event.event_type, event.from_status, event.to_status, event.message, event.metadata,
            event.created_at, actor.display_name AS actor_name
     FROM application_events event LEFT JOIN users actor ON actor.id = event.actor_id
     WHERE event.application_id = ? ORDER BY event.id`,
    [application.id],
  );
  const [paymentAttempts] = await pool.execute(
    `SELECT attempt_number, amount_cents, currency, outcome, provider, provider_reference, created_at
     FROM payment_attempts WHERE application_id = ? ORDER BY attempt_number`,
    [application.id],
  );
  const [[certificate]] = await pool.execute(
    "SELECT certificate_number, verification_code, issued_at FROM certificates WHERE application_id = ?",
    [application.id],
  );
  res.json({
    application: {
      id: application.id,
      referenceNumber: application.reference_number,
      citizenId: application.citizen_id,
      serviceSlug: application.service_slug,
      serviceName: application.service_name,
      fields: parseJson(application.form_fields),
      status: application.status,
      formData: parseJson(application.form_data),
      feeCents: application.fee_cents,
      paymentStatus: application.payment_status,
      currentStep: application.current_step_title,
      submittedAt: application.submitted_at,
      createdAt: application.created_at,
      updatedAt: application.updated_at,
      steps: steps.map((step) => ({
        id: step.id,
        position: step.position,
        title: step.title,
        officerRole: step.officer_role,
        state: step.state,
        decisionNote: step.decision_note,
        officerName: step.officer_name,
        startedAt: step.started_at,
        completedAt: step.completed_at,
      })),
      events: events.map((event) => ({
        id: event.id,
        type: event.event_type,
        fromStatus: event.from_status,
        toStatus: event.to_status,
        message: event.message,
        metadata: parseJson(event.metadata),
        actorName: event.actor_name,
        createdAt: event.created_at,
      })),
      paymentAttempts: paymentAttempts.map((attempt) => ({
        attemptNumber: attempt.attempt_number,
        amountCents: attempt.amount_cents,
        currency: attempt.currency,
        outcome: attempt.outcome,
        provider: attempt.provider,
        providerReference: attempt.provider_reference,
        createdAt: attempt.created_at,
      })),
      certificate: certificate ? {
        certificateNumber: certificate.certificate_number,
        verificationCode: certificate.verification_code,
        issuedAt: certificate.issued_at,
      } : null,
    },
  });
});

api.patch("/applications/:id", authenticate, requireAccountType("citizen"), async (req, res) => {
  const input = parseBody(z.object({ formData: z.record(z.string(), z.unknown()) }), req.body);
  const [[application]] = await pool.execute(
    `SELECT a.id, a.status, s.form_fields FROM applications a JOIN service_catalog s ON s.id = a.service_id
     WHERE a.id = ? AND a.citizen_id = ?`,
    [req.params.id, req.user.id],
  );
  if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
  if (application.status !== "draft") throw new ApiError(409, "INVALID_STATE", "Only a draft can be edited.");
  const fields = parseJson(application.form_fields);
  const normalized = normalizeFormData(fields, input.formData);
  await pool.execute("UPDATE applications SET form_data = ? WHERE id = ?", [JSON.stringify(normalized), application.id]);
  res.json({ id: application.id, status: "draft", formData: normalized });
});

api.post("/applications/:id/payments/simulate", authenticate, requireAccountType("citizen"), async (req, res) => {
  if (config.paymentMode !== "sandbox") throw new ApiError(503, "PAYMENT_SIMULATION_DISABLED", "Sandbox payment simulation is not enabled in this environment.");
  const input = parseBody(z.object({ outcome: z.enum(["success", "failure"]) }), req.body);
  res.json(await submitApplication(req.params.id, req.user.id, input.outcome));
});

api.post("/applications/:id/resubmit", authenticate, requireAccountType("citizen"), async (req, res) => {
  const input = parseBody(z.object({ formData: z.record(z.string(), z.unknown()) }), req.body);
  res.json(await resubmitApplication(req.params.id, req.user.id, input.formData));
});

api.post("/applications/:id/withdraw", authenticate, requireAccountType("citizen"), async (req, res) => {
  const input = parseBody(z.object({ note: z.string().trim().max(500).optional() }).default({}), req.body);
  res.json(await withdrawApplication(req.params.id, req.user.id, input.note));
});

api.get("/applications/:id/events/stream", authenticate, async (req, res, next) => {
  try {
    const application = await findAccessibleApplication(req.params.id, req.user);
    if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
    res.status(200).set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    let lastId = Number(req.get("Last-Event-ID") || req.query.after || 0);
    const send = (event) => {
      if (event.id <= lastId || res.writableEnded) return;
      lastId = event.id;
      res.write(`id: ${event.id}\nevent: application.update\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const unsubscribe = subscribeToApplication(application.id, send);
    const [existingEvents] = await pool.execute(
      `SELECT id, application_id, actor_id, event_type, from_status, to_status, message, metadata, created_at
       FROM application_events WHERE application_id = ? AND id > ? ORDER BY id`,
      [application.id, lastId],
    );
    for (const event of existingEvents) send({
      id: event.id,
      applicationId: event.application_id,
      actorId: event.actor_id,
      type: event.event_type,
      fromStatus: event.from_status,
      toStatus: event.to_status,
      message: event.message,
      metadata: parseJson(event.metadata),
      createdAt: event.created_at,
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ applicationId: application.id })}\n\n`);
    const heartbeat = setInterval(() => res.write(": keep-alive\n\n"), 25000);
    heartbeat.unref();
    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  } catch (error) {
    next(error);
  }
});

api.get("/applications/:id/certificate", authenticate, async (req, res) => {
  const application = await findAccessibleApplication(req.params.id, req.user);
  if (!application) throw new ApiError(404, "APPLICATION_NOT_FOUND", "Application not found.");
  const [[certificate]] = await pool.execute(
    `SELECT c.certificate_number, c.verification_code, c.issued_at, citizen.display_name AS citizen_name,
            service.name AS service_name
     FROM certificates c
     JOIN applications a ON a.id = c.application_id
     JOIN users citizen ON citizen.id = a.citizen_id
     JOIN service_catalog service ON service.id = a.service_id
     WHERE c.application_id = ?`,
    [application.id],
  );
  if (!certificate) throw new ApiError(404, "CERTIFICATE_NOT_FOUND", "No certificate has been issued for this application.");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename=\"${certificate.certificate_number}.pdf\"`);
  const pdf = new PDFDocument({
    size: "A4",
    margin: 54,
    info: {
      Title: `${certificate.service_name} certificate`,
      Author: config.issuer,
      Subject: `Certificate ${certificate.certificate_number}`,
    },
  });
  pdf.pipe(res);
  const pageWidth = pdf.page.width;
  const pageHeight = pdf.page.height;
  const frame = 28;
  const contentLeft = 58;
  const contentWidth = pageWidth - contentLeft * 2;
  const issuedDate = new Date(certificate.issued_at).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

  pdf.rect(frame, frame, pageWidth - frame * 2, pageHeight - frame * 2).lineWidth(1).strokeColor("#8eaa99").stroke();
  pdf.rect(frame + 6, frame + 6, pageWidth - (frame + 6) * 2, pageHeight - (frame + 6) * 2).lineWidth(.5).strokeColor("#d5e2d9").stroke();
  pdf.circle(pageWidth / 2, 81, 15).fill("#245c50");
  pdf.fontSize(13).fillColor("#ffffff").text("C", pageWidth / 2 - 5, 73, { width: 10, align: "center" });
  pdf.fontSize(9).fillColor("#527366").text(config.issuer.toUpperCase(), contentLeft, 108, { width: contentWidth, align: "center", characterSpacing: 1.1 });
  pdf.moveTo(contentLeft + 52, 126).lineTo(pageWidth - contentLeft - 52, 126).lineWidth(1).strokeColor("#d2a253").stroke();
  pdf.fontSize(26).fillColor("#1c302c").text("Certificate of Completion", contentLeft, 148, { width: contentWidth, align: "center" });
  pdf.fontSize(10).fillColor("#718179").text("OFFICIAL SERVICE RECORD", contentLeft, 187, { width: contentWidth, align: "center", characterSpacing: .8 });
  pdf.fontSize(11).fillColor("#53665e").text("This certificate is issued to", contentLeft, 238, { width: contentWidth, align: "center" });
  pdf.fontSize(23).fillColor("#1c302c").text(certificate.citizen_name, contentLeft, 263, { width: contentWidth, align: "center", lineBreak: false });
  pdf.moveTo(contentLeft + 95, 301).lineTo(pageWidth - contentLeft - 95, 301).lineWidth(.7).strokeColor("#d9e3dd").stroke();
  pdf.fontSize(10).fillColor("#53665e").text("for completing all required review steps for", contentLeft, 324, { width: contentWidth, align: "center" });
  pdf.fontSize(18).fillColor("#245c50").text(certificate.service_name, contentLeft + 12, 349, { width: contentWidth - 24, align: "center", height: 48, ellipsis: true });
  pdf.fontSize(9).fillColor("#718179").text("The application was reviewed and approved through the configured service workflow.", contentLeft, 405, { width: contentWidth, align: "center" });

  const panelY = 455;
  const panelHeight = 91;
  const halfWidth = (contentWidth - 12) / 2;
  const detailPanels = [
    { x: contentLeft, label: "CERTIFICATE NUMBER", value: certificate.certificate_number },
    { x: contentLeft + halfWidth + 12, label: "APPLICATION REFERENCE", value: application.reference_number },
    { x: contentLeft, label: "DATE ISSUED", value: issuedDate },
    { x: contentLeft + halfWidth + 12, label: "ISSUING AUTHORITY", value: config.issuer },
  ];
  for (const [index, item] of detailPanels.entries()) {
    const rowY = panelY + Math.floor(index / 2) * (panelHeight + 10);
    pdf.roundedRect(item.x, rowY, halfWidth, panelHeight, 4).fillAndStroke("#f4f7f5", "#e0e8e3");
    pdf.fontSize(7).fillColor("#718179").text(item.label, item.x + 13, rowY + 15, { width: halfWidth - 26, characterSpacing: .6 });
    pdf.fontSize(index === 3 ? 10 : 11).fillColor("#263f35").text(item.value, item.x + 13, rowY + 36, { width: halfWidth - 26, height: 34, ellipsis: true });
  }

  const verificationY = panelY + panelHeight * 2 + 23;
  pdf.fontSize(8).fillColor("#718179").text("CERTIFICATE VERIFICATION CODE", contentLeft, verificationY, { width: contentWidth, align: "center", characterSpacing: .7 });
  pdf.fontSize(13).fillColor("#245c50").text(certificate.verification_code, contentLeft, verificationY + 16, { width: contentWidth, align: "center", characterSpacing: 1.1 });
  pdf.moveTo(contentLeft, pageHeight - 106).lineTo(pageWidth - contentLeft, pageHeight - 106).lineWidth(.7).strokeColor("#d9e3dd").stroke();
  pdf.fontSize(8).fillColor("#718179").text("This generated document confirms completion of this portal workflow. Its legal effect depends on the issuing agency and applicable law. Verify the certificate using the code above.", contentLeft, pageHeight - 91, { width: contentWidth, align: "center", lineGap: 3 });
  pdf.fontSize(7).fillColor("#8a9890").text("CIVIC SERVICES  |  DIGITAL CERTIFICATE", contentLeft, pageHeight - 53, { width: contentWidth, align: "center", characterSpacing: .7 });
  pdf.end();
});

api.get("/certificates/:verificationCode/verify", async (req, res) => {
  const code = String(req.params.verificationCode).toUpperCase();
  if (!/^[A-F0-9]{32}$/.test(code)) throw new ApiError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found.");
  const [[certificate]] = await pool.execute(
    `SELECT c.certificate_number, c.issued_at, a.reference_number, service.name AS service_name
     FROM certificates c JOIN applications a ON a.id = c.application_id
     JOIN service_catalog service ON service.id = a.service_id
     WHERE c.verification_code = ? AND a.status = 'issued'`,
    [code],
  );
  if (!certificate) throw new ApiError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found.");
  res.json({ valid: true, certificateNumber: certificate.certificate_number, referenceNumber: certificate.reference_number, serviceName: certificate.service_name, issuedAt: certificate.issued_at });
});

api.get("/officer/queue", authenticate, requireAccountType("officer"), async (req, res) => {
  const [applications] = await pool.execute(
    `SELECT a.id, a.reference_number, a.status, a.created_at, a.updated_at, a.submitted_at,
            service.name AS service_name, step.title AS current_step_title, citizen.display_name AS citizen_name
     FROM application_steps step
     JOIN applications a ON a.id = step.application_id
     JOIN service_catalog service ON service.id = a.service_id
     JOIN users citizen ON citizen.id = a.citizen_id
     WHERE step.assigned_officer_id = ? AND step.state = 'in_review' AND a.status = 'in_review'
     ORDER BY a.submitted_at, a.created_at LIMIT 100`,
    [req.user.id],
  );
  res.json({ applications });
});

api.post("/officer/applications/:id/decision", authenticate, requireAccountType("officer"), async (req, res) => {
  const input = parseBody(z.object({
    decision: z.enum(["approve", "reject", "request_changes", "return_to_previous"]),
    note: z.string().trim().max(2000).optional().default(""),
  }), req.body);
  res.json(await decideApplication(req.params.id, req.user, input.decision, input.note));
});

app.use("/api", api);

const distPath = fileURLToPath(new URL("../dist", import.meta.url));
if (config.production && existsSync(path.join(distPath, "index.html"))) {
  app.use(express.static(distPath, { index: false, maxAge: "1h" }));
  app.use((req, res, next) => {
    if (req.method !== "GET" || !req.accepts("html") || req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(distPath, "index.html"));
  });
}

app.use((req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found." } }));
app.use((error, _req, res, _next) => {
  const status = Number(error.status) || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({
    error: {
      code: error.code || "INTERNAL_ERROR",
      message: status >= 500 ? "An unexpected error occurred." : error.message,
    },
  });
});

export { app };