import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import bcrypt from "bcryptjs";
import { app } from "./app.js";
import { pool } from "./db.js";

after(async () => {
  await pool.end();
});

test("citizen application moves through officer workflow and issues a verifiable certificate", async () => {
  const suffix = randomUUID();
  const citizenEmail = `citizen-${suffix}@example.test`;
  const testPassword = `Test-${randomUUID()}-Long!`;
  const serviceId = randomUUID();
  const templateId = randomUUID();
  const officerRoles = ["intake", "case", "approver"].map((role) => `integration_${role}_${suffix.replaceAll("-", "")}`);
  const officerIds = officerRoles.map(() => randomUUID());
  const officerEmails = officerRoles.map((role) => `${role}@example.test`);
  const officerHash = await bcrypt.hash(testPassword, 4);
  let applicationId;
  let server;

  try {
    await pool.execute(
      "INSERT INTO service_catalog (id, slug, name, description, form_fields, fee_cents) VALUES (?, ?, ?, ?, ?, 0)",
      [serviceId, `integration-${suffix}`, "Integration Service", "Temporary workflow test service.", JSON.stringify([{ key: "details", label: "Details", type: "textarea", required: true, maxLength: 500 }])],
    );
    await pool.execute(
      "INSERT INTO workflow_templates (id, service_id, version, name, is_active) VALUES (?, ?, 1, ?, TRUE)",
      [templateId, serviceId, "Integration workflow"],
    );
    const titles = ["Intake review", "Case review", "Final approval"];
    for (let index = 0; index < titles.length; index += 1) {
      await pool.execute(
        "INSERT INTO workflow_template_steps (id, template_id, position, title, officer_role) VALUES (?, ?, ?, ?, ?)",
        [randomUUID(), templateId, index + 1, titles[index], officerRoles[index]],
      );
      await pool.execute(
        `INSERT INTO users (id, email, display_name, password_hash, account_type, officer_role)
         VALUES (?, ?, ?, ?, 'officer', ?)`,
        [officerIds[index], officerEmails[index], `Test ${titles[index]}`, officerHash, officerRoles[index]],
      );
    }

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    const request = async (path, { method = "GET", body, cookie } = {}) => {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const contentType = response.headers.get("content-type") || "";
      const result = contentType.includes("application/pdf") ? Buffer.from(await response.arrayBuffer()) : await response.json();
      return { response, result, cookie: response.headers.get("set-cookie")?.split(";", 1)[0] };
    };
    const requireOk = (result) => {
      assert.ok(result.response.ok, JSON.stringify(result.result));
      return result.result;
    };

    const registration = await request("/auth/register", {
      method: "POST",
      body: { displayName: "Test Citizen", email: citizenEmail, password: testPassword },
    });
    requireOk(registration);
    const citizenCookie = registration.cookie;
    assert.ok(citizenCookie);

    const draft = requireOk(await request("/applications", {
      method: "POST",
      cookie: citizenCookie,
      body: { serviceSlug: `integration-${suffix}`, formData: { details: "A workflow integration test application." } },
    }));
    applicationId = draft.id;
    assert.equal(draft.status, "draft");
    requireOk(await request(`/applications/${applicationId}/submit`, { method: "POST", cookie: citizenCookie, body: {} }));

    const [[payment]] = await pool.execute("SELECT amount_cents, status, provider FROM payment_records WHERE application_id = ?", [applicationId]);
    assert.deepEqual(payment, { amount_cents: 0, status: "waived", provider: "zero-fee" });

    const signInOfficer = async (index) => {
      const login = await request("/auth/login", {
        method: "POST",
        body: { email: officerEmails[index], password: testPassword },
      });
      requireOk(login);
      return login.cookie;
    };
    const officerAction = async (index, decision, note = "") => {
      const cookie = await signInOfficer(index);
      const queue = requireOk(await request("/officer/queue", { cookie }));
      assert.ok(queue.applications.some((item) => item.id === applicationId));
      return requireOk(await request(`/officer/applications/${applicationId}/decision`, {
        method: "POST",
        cookie,
        body: { decision, note },
      }));
    };

    await officerAction(0, "approve");
    assert.equal((await officerAction(1, "request_changes", "Please clarify the request.")).status, "needs_resubmission");
    requireOk(await request(`/applications/${applicationId}/resubmit`, {
      method: "POST",
      cookie: citizenCookie,
      body: { formData: { details: "Clarified request for the test review." } },
    }));
    await officerAction(1, "approve");
    await officerAction(2, "return_to_previous", "Please verify one detail again.");
    await officerAction(1, "approve");
    const finalDecision = await officerAction(2, "approve");
    assert.equal(finalDecision.status, "issued");

    const tracked = requireOk(await request(`/applications/${applicationId}`, { cookie: citizenCookie }));
    assert.equal(tracked.application.status, "issued");
    assert.equal(tracked.application.steps.length, 3);
    assert.ok(tracked.application.events.some((event) => event.type === "returned_to_previous_officer"));
    assert.ok(tracked.application.events.some((event) => event.type === "resubmitted"));
    assert.ok(tracked.application.certificate?.verificationCode);

    const pdf = await request(`/applications/${applicationId}/certificate`, { cookie: citizenCookie });
    assert.ok(pdf.response.ok);
    assert.equal(pdf.response.headers.get("content-type"), "application/pdf");
    assert.equal(pdf.result.subarray(0, 4).toString(), "%PDF");

    const verification = requireOk(await request(`/certificates/${tracked.application.certificate.verificationCode}/verify`));
    assert.equal(verification.valid, true);
    assert.equal(verification.referenceNumber, draft.referenceNumber);
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    if (applicationId) {
      await pool.execute("DELETE FROM certificates WHERE application_id = ?", [applicationId]);
      await pool.execute("DELETE FROM applications WHERE id = ?", [applicationId]);
    }
    await pool.execute("DELETE FROM workflow_template_steps WHERE template_id = ?", [templateId]);
    await pool.execute("DELETE FROM workflow_templates WHERE id = ?", [templateId]);
    await pool.execute("DELETE FROM service_catalog WHERE id = ?", [serviceId]);
    await pool.execute("DELETE FROM users WHERE email IN (?, ?, ?)", officerEmails);
    await pool.execute("DELETE FROM users WHERE email = ?", [citizenEmail]);
  }
});