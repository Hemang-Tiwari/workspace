import { readdir } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pool } from "./db.js";

try {
  const schema = await readFile(fileURLToPath(new URL("./schema.sql", import.meta.url)), "utf8");
  const statements = schema.split(/;\s*(?:\r?\n|$)/).map((statement) => statement.trim()).filter(Boolean);
  const connection = await pool.getConnection();
  try {
    for (const statement of statements) await connection.query(statement);
  } finally {
    connection.release();
  }

  const migrationDirectory = new URL("./migrations/", import.meta.url);
  const migrations = (await readdir(migrationDirectory)).filter((file) => file.endsWith(".sql")).sort();
  for (const file of migrations) {
    const version = file.slice(0, -4);
    const [[applied]] = await pool.execute("SELECT version FROM schema_migrations WHERE version = ?", [version]);
    if (applied) continue;

    const migration = await readFile(fileURLToPath(new URL(file, migrationDirectory)), "utf8");
    const migrationStatements = migration.split(/;\s*(?:\r?\n|$)/).map((statement) => statement.trim()).filter(Boolean);
    const migrationConnection = await pool.getConnection();
    try {
      await migrationConnection.beginTransaction();
      for (const statement of migrationStatements) await migrationConnection.query(statement);
      await migrationConnection.execute("INSERT INTO schema_migrations (version) VALUES (?)", [version]);
      await migrationConnection.commit();
      console.log(`Applied database migration ${version}.`);
    } catch (error) {
      await migrationConnection.rollback();
      throw error;
    } finally {
      migrationConnection.release();
    }
  }
  console.log(`Ensured ${statements.length} base schema statements.`);
} catch (error) {
  console.error("Database migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}