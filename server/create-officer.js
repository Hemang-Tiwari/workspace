import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "./db.js";

const roles = ["intake_officer", "case_officer", "approving_officer"];
const input = z.object({
  email: z.string().email().max(254),
  name: z.string().trim().min(2).max(120),
  role: z.enum(roles),
  password: z.string().min(12).max(200),
});

try {
  const officer = input.parse({
    email: process.env.OFFICER_EMAIL,
    name: process.env.OFFICER_NAME,
    role: process.env.OFFICER_ROLE,
    password: process.env.OFFICER_PASSWORD,
  });
  const passwordHash = await bcrypt.hash(officer.password, 12);
  await pool.execute(
    `INSERT INTO users (id, email, display_name, password_hash, account_type, officer_role)
     VALUES (?, ?, ?, ?, 'officer', ?)
     ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), password_hash = VALUES(password_hash), account_type = 'officer', officer_role = VALUES(officer_role), is_active = TRUE`,
    [randomUUID(), officer.email.toLowerCase(), officer.name, passwordHash, officer.role],
  );
  console.log(`Officer ${officer.email.toLowerCase()} provisioned with role ${officer.role}.`);
} catch (error) {
  console.error("Officer provisioning failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}