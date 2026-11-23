import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, normalizeFormData } from "./workflow.js";

const fields = [
  { key: "details", label: "Details", type: "textarea", required: true, maxLength: 30 },
  { key: "count", label: "Count", type: "number", required: true, min: 1, max: 5 },
  { key: "kind", label: "Kind", type: "select", required: true, options: ["A", "B"] },
];

test("normalizes valid service form data", () => {
  assert.deepEqual(normalizeFormData(fields, { details: "  Request  ", count: "3", kind: "A" }, true), {
    details: "Request",
    count: 3,
    kind: "A",
  });
});

test("allows partial draft data but rejects incomplete submission", () => {
  assert.deepEqual(normalizeFormData(fields, { details: "Draft" }), { details: "Draft" });
  assert.throws(() => normalizeFormData(fields, { details: "Draft" }, true), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "REQUIRED_FIELD");
    return true;
  });
});

test("rejects unknown, overlong, and out-of-range values", () => {
  assert.throws(() => normalizeFormData(fields, { unexpected: "value" }), { code: "UNKNOWN_FIELD" });
  assert.throws(() => normalizeFormData(fields, { details: "x".repeat(31) }), { code: "INVALID_FIELD" });
  assert.throws(() => normalizeFormData(fields, { count: "9" }), { code: "INVALID_FIELD" });
  assert.throws(() => normalizeFormData(fields, { kind: "C" }), { code: "INVALID_FIELD" });
});