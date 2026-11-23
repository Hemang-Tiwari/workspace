import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "./db.js";

const workflowSchema = z.object({
  serviceSlug: z.string().trim().min(1).max(80),
  name: z.string().trim().min(2).max(140),
  steps: z.array(z.object({
    title: z.string().trim().min(2).max(140),
    officerRole: z.string().trim().regex(/^[a-z][a-z0-9_]{1,79}$/),
    guidance: z.string().trim().max(2000).optional().default(""),
  })).min(1).max(32),
});

function parseInput() {
  let steps;
  try {
    steps = JSON.parse(process.env.WORKFLOW_STEPS_JSON || "");
  } catch {
    throw new Error("WORKFLOW_STEPS_JSON must be valid JSON.");
  }
  const parsed = workflowSchema.safeParse({
    serviceSlug: process.env.WORKFLOW_SERVICE_SLUG,
    name: process.env.WORKFLOW_NAME,
    steps,
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || "Invalid workflow configuration.");
  return parsed.data;
}

async function publishWorkflow(input) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[service]] = await connection.execute(
      "SELECT id FROM service_catalog WHERE slug = ? AND is_active = TRUE FOR UPDATE",
      [input.serviceSlug],
    );
    if (!service) throw new Error(`Active service not found: ${input.serviceSlug}`);
    const [[current]] = await connection.execute(
      "SELECT COALESCE(MAX(version), 0) AS version FROM workflow_templates WHERE service_id = ?",
      [service.id],
    );
    const version = Number(current.version) + 1;
    const templateId = randomUUID();
    await connection.execute("UPDATE workflow_templates SET is_active = FALSE WHERE service_id = ?", [service.id]);
    await connection.execute(
      "INSERT INTO workflow_templates (id, service_id, version, name, is_active) VALUES (?, ?, ?, ?, TRUE)",
      [templateId, service.id, version, input.name],
    );
    for (const [index, step] of input.steps.entries()) {
      await connection.execute(
        `INSERT INTO workflow_template_steps (id, template_id, position, title, officer_role, guidance)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [randomUUID(), templateId, index + 1, step.title, step.officerRole, step.guidance || null],
      );
    }
    await connection.commit();
    return version;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

try {
  const version = await publishWorkflow(parseInput());
  console.log(`Published workflow version ${version}. New applications will use it; existing applications keep their original steps.`);
} catch (error) {
  console.error("Workflow publish failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}