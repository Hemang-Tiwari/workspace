import "dotenv/config";
import { randomBytes } from "node:crypto";

const production = process.env.NODE_ENV === "production";

if (production && !process.env.AUTH_SECRET) {
  throw new Error("AUTH_SECRET must be configured in production.");
}

export const config = {
  port: Number(process.env.PORT || 3001),
  databaseUrl: process.env.DATABASE_URL || "mysql://developer:devpass@hemang-db:3306/taskdb",
  authSecret: process.env.AUTH_SECRET || randomBytes(48).toString("base64url"),
  cookieSecure: process.env.COOKIE_SECURE === "true" || production,
  issuer: process.env.CIVIC_ISSUER || "Civic Services",
  paymentMode: process.env.PAYMENT_MODE || (production ? "disabled" : "sandbox"),
  production,
};

if (production && config.paymentMode === "sandbox") {
  throw new Error("Sandbox payment simulation must not be enabled in production.");
}