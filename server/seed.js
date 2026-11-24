import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { pool } from "./db.js";

const services = [
  {
    slug: "benefits-support",
    name: "Benefits and support",
    description: "Find financial help, family support, and benefits you may be eligible for.",
    fields: [
      { key: "support_type", section: "Your situation", label: "What support do you need?", type: "select", required: true, options: ["Income support", "Family support", "Disability support", "Other"], helpText: "Choose the option that best matches your request." },
      { key: "household_size", section: "Your situation", label: "People in your household", type: "number", required: true, min: 1, max: 20, helpText: "Include yourself and anyone you currently support." },
      { key: "income_band", section: "Your situation", label: "Approximate monthly household income", type: "select", required: true, options: ["No household income", "Under $1,000", "$1,000 to $2,499", "$2,500 to $4,999", "$5,000 or more", "Prefer not to say"] },
      { key: "details", section: "Request details", label: "How can we help?", type: "textarea", required: true, maxLength: 3000, placeholder: "Share the details that will help us understand your request.", helpText: "Please do not include bank account numbers or other financial credentials." },
      { key: "contact_email", section: "How to reach you", label: "Email for application updates", type: "email", required: true, maxLength: 254, placeholder: "you@example.com" },
      { key: "contact_phone", section: "How to reach you", label: "Phone number (optional)", type: "tel", required: false, maxLength: 24, placeholder: "+1 555 010 1234", helpText: "Include your country code if you are outside the United States." },
    ],
  },
  {
    slug: "tax-payments",
    name: "Taxes and payments",
    description: "Manage tax details, make a payment, or find help with a bill.",
    fields: [
      { key: "tax_year", section: "Tax request", label: "Tax year", type: "number", required: true, min: 2000, max: 2035, helpText: "Enter a year from 2000 to 2035." },
      { key: "issue_type", section: "Tax request", label: "What do you need help with?", type: "select", required: true, options: ["A bill", "A return", "A payment", "An amended return", "Other"] },
      { key: "reference_number", section: "Tax request", label: "Notice or reference number (optional)", type: "text", required: false, maxLength: 40, placeholder: "For example, the reference shown on your notice" },
      { key: "details", section: "Request details", label: "Describe your request", type: "textarea", required: true, maxLength: 3000, placeholder: "Tell us what happened and what help you need.", helpText: "Do not include full payment-card or bank-account numbers." },
      { key: "contact_email", section: "How to reach you", label: "Email for application updates", type: "email", required: true, maxLength: 254, placeholder: "you@example.com" },
    ],
  },
  {
    slug: "identity-documents",
    name: "Identity and documents",
    description: "Apply for, renew, or update your personal documents.",
    fields: [
      { key: "document_type", section: "Document request", label: "Document type", type: "select", required: true, options: ["Identity card", "Certificate", "Permit", "Other"] },
      { key: "request_type", section: "Document request", label: "What would you like to do?", type: "select", required: true, options: ["Apply", "Renew", "Update details", "Replace"] },
      { key: "legal_name", section: "Document request", label: "Name as it should appear", type: "text", required: true, maxLength: 120, placeholder: "First and last name" },
      { key: "mailing_address", section: "Delivery details", label: "Mailing address", type: "textarea", required: true, maxLength: 500, placeholder: "Street, city, state or region, postal code" },
      { key: "contact_email", section: "How to reach you", label: "Email for application updates", type: "email", required: true, maxLength: 254, placeholder: "you@example.com" },
      { key: "details", section: "Additional information", label: "Anything else we should know?", type: "textarea", required: false, maxLength: 2000, placeholder: "Add optional details about your request." },
    ],
  },
  {
    slug: "housing-local-services",
    name: "Housing and local services",
    description: "Get help with housing, your neighborhood, and local services.",
    fields: [
      { key: "support_type", section: "Property or service", label: "What do you need help with?", type: "select", required: true, options: ["Housing support", "Home repair", "Neighborhood issue", "Accessibility", "Other"] },
      { key: "address", section: "Property or service", label: "Address or neighborhood", type: "textarea", required: true, maxLength: 300, placeholder: "Street address or nearest intersection" },
      { key: "urgency", section: "Property or service", label: "How urgent is this?", type: "select", required: true, options: ["Routine", "Time-sensitive", "Urgent but not an emergency"], helpText: "If someone is in immediate danger, contact local emergency services." },
      { key: "details", section: "Request details", label: "Describe the situation", type: "textarea", required: true, maxLength: 3000, placeholder: "What happened, and what outcome would help?" },
      { key: "contact_email", section: "How to reach you", label: "Email for application updates", type: "email", required: true, maxLength: 254, placeholder: "you@example.com" },
      { key: "contact_phone", section: "How to reach you", label: "Phone number (optional)", type: "tel", required: false, maxLength: 24, placeholder: "+1 555 010 1234" },
    ],
  },
  {
    slug: "health-care",
    name: "Health and care",
    description: "Find health resources, care services, and help for your family.",
    fields: [
      { key: "care_type", section: "Support request", label: "Type of care or support", type: "select", required: true, options: ["Health resources", "Family care", "Accessibility", "Caregiver support", "Other"] },
      { key: "support_for", section: "Support request", label: "Who is this support for?", type: "select", required: true, options: ["Myself", "A family member", "Someone I care for", "Other"] },
      { key: "details", section: "Support request", label: "What support are you looking for?", type: "textarea", required: true, maxLength: 3000, placeholder: "Describe the service or accommodation that would help.", helpText: "Please do not include emergency information or detailed medical records." },
      { key: "contact_email", section: "How to reach you", label: "Email for application updates", type: "email", required: true, maxLength: 254, placeholder: "you@example.com" },
      { key: "contact_phone", section: "How to reach you", label: "Phone number (optional)", type: "tel", required: false, maxLength: 24, placeholder: "+1 555 010 1234" },
    ],
  },
  {
    slug: "work-retirement",
    name: "Work and retirement",
    description: "Explore employment resources, workplace information, and retirement support.",
    fields: [
      { key: "request_type", section: "Work and retirement", label: "What do you need help with?", type: "select", required: true, options: ["Finding work", "Workplace information", "Retirement support", "Training", "Other"] },
      { key: "employment_status", section: "Work and retirement", label: "Current work situation", type: "select", required: true, options: ["Employed", "Looking for work", "Self-employed", "Retired", "Prefer not to say"] },
      { key: "details", section: "Request details", label: "Describe what you need", type: "textarea", required: true, maxLength: 3000, placeholder: "Share the details that will help us route your request." },
      { key: "contact_email", section: "How to reach you", label: "Email for application updates", type: "email", required: true, maxLength: 254, placeholder: "you@example.com" },
      { key: "contact_phone", section: "How to reach you", label: "Phone number (optional)", type: "tel", required: false, maxLength: 24, placeholder: "+1 555 010 1234" },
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
    await pool.execute(
      `INSERT INTO workflow_templates (id, service_id, version, name, is_active)
       VALUES (?, ?, 1, ?, TRUE)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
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