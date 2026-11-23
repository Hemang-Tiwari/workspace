import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { pool } from "./db.js";

const services = [
  {
    slug: "benefits-support",
    name: "Benefits and support",
    description: "Find financial help, family support, and benefits you may be eligible for.",
    fields: [
      { key: "support_type", label: "What support do you need?", type: "select", required: true, options: ["Income support", "Family support", "Disability support", "Other"] },
      { key: "household_size", label: "How many people are in your household?", type: "number", required: true, min: 1, max: 20 },
      { key: "details", label: "Tell us a little more", type: "textarea", required: true, maxLength: 3000 },
    ],
  },
  {
    slug: "tax-payments",
    name: "Taxes and payments",
    description: "Manage tax details, make a payment, or find help with a bill.",
    fields: [
      { key: "tax_year", label: "Tax year", type: "text", required: true, maxLength: 4 },
      { key: "issue_type", label: "What do you need help with?", type: "select", required: true, options: ["A bill", "A return", "A payment", "Other"] },
      { key: "details", label: "Describe your request", type: "textarea", required: true, maxLength: 3000 },
    ],
  },
  {
    slug: "identity-documents",
    name: "Identity and documents",
    description: "Apply for, renew, or update your personal documents.",
    fields: [
      { key: "document_type", label: "Document type", type: "select", required: true, options: ["Identity card", "Certificate", "Permit", "Other"] },
      { key: "request_type", label: "What would you like to do?", type: "select", required: true, options: ["Apply", "Renew", "Update details", "Replace"] },
      { key: "details", label: "Additional details", type: "textarea", required: true, maxLength: 3000 },
    ],
  },
  {
    slug: "housing-local-services",
    name: "Housing and local services",
    description: "Get help with housing, your neighborhood, and local services.",
    fields: [
      { key: "address", label: "Address or neighborhood", type: "text", required: true, maxLength: 240 },
      { key: "support_type", label: "What do you need help with?", type: "select", required: true, options: ["Housing support", "Repairs", "Local issue", "Other"] },
      { key: "details", label: "Describe your request", type: "textarea", required: true, maxLength: 3000 },
    ],
  },
  {
    slug: "health-care",
    name: "Health and care",
    description: "Find health resources, care services, and help for your family.",
    fields: [
      { key: "care_type", label: "Type of care or support", type: "select", required: true, options: ["Health resources", "Family care", "Accessibility", "Other"] },
      { key: "details", label: "Tell us what you need", type: "textarea", required: true, maxLength: 3000 },
    ],
  },
  {
    slug: "work-retirement",
    name: "Work and retirement",
    description: "Explore employment resources, workplace information, and retirement support.",
    fields: [
      { key: "request_type", label: "What do you need help with?", type: "select", required: true, options: ["Finding work", "Workplace information", "Retirement support", "Other"] },
      { key: "details", label: "Describe your request", type: "textarea", required: true, maxLength: 3000 },
    ],
  },
];

const workflowSteps = [
  { title: "Initial review", officerRole: "intake_officer", guidance: "Check application completeness and route it to the relevant case officer." },
  { title: "Case assessment", officerRole: "case_officer", guidance: "Assess the request and record any evidence or clarifications needed." },
  { title: "Final decision", officerRole: "approving_officer", guidance: "Review the completed assessment and make the final decision." },
];

async function seedCatalog() {
  for (const service of services) {
    const serviceId = randomUUID();
    await pool.execute(
      `INSERT INTO service_catalog (id, slug, name, description, form_fields, fee_cents, is_active)
       VALUES (?, ?, ?, ?, ?, 0, TRUE)
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), form_fields = VALUES(form_fields), fee_cents = 0, is_active = TRUE`,
      [serviceId, service.slug, service.name, service.description, JSON.stringify(service.fields)],
    );
    const [[savedService]] = await pool.execute("SELECT id FROM service_catalog WHERE slug = ?", [service.slug]);
    const templateId = randomUUID();
    await pool.execute("UPDATE workflow_templates SET is_active = FALSE WHERE service_id = ?", [savedService.id]);
    await pool.execute(
      `INSERT INTO workflow_templates (id, service_id, version, name, is_active)
       VALUES (?, ?, 1, ?, TRUE)
       ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = TRUE`,
      [templateId, savedService.id, `${service.name} review`],
    );
    const [[savedTemplate]] = await pool.execute(
      "SELECT id FROM workflow_templates WHERE service_id = ? AND version = 1",
      [savedService.id],
    );
    for (const [index, step] of workflowSteps.entries()) {
      await pool.execute(
        `INSERT INTO workflow_template_steps (id, template_id, position, title, officer_role, guidance)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE title = VALUES(title), officer_role = VALUES(officer_role), guidance = VALUES(guidance)`,
        [randomUUID(), savedTemplate.id, index + 1, step.title, step.officerRole, step.guidance],
      );
    }
  }
}

async function seedDemoOfficers() {
  if (process.env.SEED_DEMO_USERS !== "true") return;
  if (process.env.NODE_ENV === "production") throw new Error("Demo accounts cannot be seeded in production.");
  const password = process.env.DEMO_USER_PASSWORD;
  if (!password || password.length < 12) throw new Error("Set DEMO_USER_PASSWORD to at least 12 characters to seed demo officers.");
  const officers = [
    ["intake@civic.local", "Intake Officer", "intake_officer"],
    ["caseworker@civic.local", "Case Officer", "case_officer"],
    ["approver@civic.local", "Approving Officer", "approving_officer"],
  ];
  const passwordHash = await bcrypt.hash(password, 12);
  for (const [email, displayName, officerRole] of officers) {
    await pool.execute(
      `INSERT INTO users (id, email, display_name, password_hash, account_type, officer_role)
       VALUES (?, ?, ?, ?, 'officer', ?)
       ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), password_hash = VALUES(password_hash), account_type = 'officer', officer_role = VALUES(officer_role), is_active = TRUE`,
      [randomUUID(), email, displayName, passwordHash, officerRole],
    );
  }
  console.log("Seeded three development officers; password was read from the environment.");
}

try {
  await seedCatalog();
  await seedDemoOfficers();
  console.log(`Seeded ${services.length} services with editable three-step workflow templates.`);
} catch (error) {
  console.error("Database seed failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}