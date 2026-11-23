import { app } from "./app.js";
import { config } from "./config.js";
import { pool } from "./db.js";

try {
  await pool.query("SELECT 1");
  const server = app.listen(config.port, "0.0.0.0", () => {
    console.log(`Civic Services API listening on port ${config.port}.`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch (error) {
  console.error("API startup failed:", error.message);
  await pool.end();
  process.exitCode = 1;
}