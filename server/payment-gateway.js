import { randomBytes } from "node:crypto";

const outcomes = new Set(["success", "failure"]);

export const sandboxPaymentGateway = {
  provider: "sandbox-proxy",

  async processPayment({ amountCents, outcome }) {
    if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
      throw new TypeError("Payment amount must be a non-negative integer number of cents.");
    }
    if (!outcomes.has(outcome)) throw new TypeError("Sandbox outcome must be success or failure.");
    return {
      provider: this.provider,
      amountCents,
      outcome,
      providerReference: `SIM-${Date.now()}-${randomBytes(6).toString("hex").toUpperCase()}`,
      processedAt: new Date(),
    };
  },
};