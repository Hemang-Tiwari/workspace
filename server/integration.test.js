import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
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
  let eventStreamController;
  let eventStreamReader;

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
    const failedPayment = requireOk(await request(`/applications/${applicationId}/payments/simulate`, {
      method: "POST",
      cookie: citizenCookie,
      body: { outcome: "failure" },
    }));
    assert.equal(failedPayment.status, "payment_failed");
    assert.equal(failedPayment.payment.attemptNumber, 1);
    const failedApplication = requireOk(await request(`/applications/${applicationId}`, { cookie: citizenCookie }));
    assert.equal(failedApplication.application.status, "payment_failed");
    assert.equal(failedApplication.application.steps.length, 0);
    assert.equal(failedApplication.application.paymentAttempts[0].outcome, "failure");

    const successfulPayment = requireOk(await request(`/applications/${applicationId}/payments/simulate`, {
      method: "POST",
      cookie: citizenCookie,
      body: { outcome: "success" },
    }));
    assert.equal(successfulPayment.status, "in_review");
    assert.equal(successfulPayment.payment.attemptNumber, 2);
    assert.equal(successfulPayment.payment.amountCents, 0);

    eventStreamController = new AbortController();
    const streamResponse = await fetch(`${baseUrl}/applications/${applicationId}/events/stream`, {
      headers: { Cookie: citizenCookie },
      signal: eventStreamController.signal,
    });
    assert.equal(streamResponse.status, 200);
    eventStreamReader = streamResponse.body.getReader();
    const decoder = new TextDecoder();
    let streamText = "";
    const waitForSseText = async (expected) => {
      const deadline = Date.now() + 3000;
      while (!streamText.includes(expected)) {
        const remaining = deadline - Date.now();
        assert.ok(remaining > 0, `Timed out waiting for SSE event: ${expected}`);
        let timeout;
        try {
          const result = await Promise.race([
            eventStreamReader.read(),
            new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("SSE event timed out.")), remaining); }),
          ]);
          assert.ok(!result.done, "SSE stream closed before the expected event.");
          streamText += decoder.decode(result.value, { stream: true });
        } finally {
          clearTimeout(timeout);
        }
      }
      return streamText;
    };
    await waitForSseText("event: connected");

    const [[payment]] = await pool.execute("SELECT amount_cents, status, provider FROM payment_records WHERE application_id = ?", [applicationId]);
    assert.deepEqual(payment, { amount_cents: 0, status: "paid", provider: "sandbox-proxy" });
    const [paymentAttempts] = await pool.execute(
      "SELECT attempt_number, outcome, amount_cents FROM payment_attempts WHERE application_id = ? ORDER BY attempt_number",
      [applicationId],
    );
    assert.deepEqual(paymentAttempts, [
      { attempt_number: 1, outcome: "failure", amount_cents: 0 },
      { attempt_number: 2, outcome: "success", amount_cents: 0 },
    ]);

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
    assert.match(await waitForSseText('"type":"step_approved"'), /event: application\.update/);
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
    eventStreamController?.abort();
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    if (applicationId) {
      await pool.execute("DELETE FROM payment_attempts WHERE application_id = ?", [applicationId]);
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

test("operators can publish a new active workflow version from JSON", async () => {
  const suffix = randomUUID();
  const serviceId = randomUUID();
  const initialTemplateId = randomUUID();
  const slug = `workflow-publish-${suffix}`;

  try {
    await pool.execute(
      "INSERT INTO service_catalog (id, slug, name, description, form_fields, fee_cents) VALUES (?, ?, ?, ?, ?, 0)",
      [serviceId, slug, "Workflow Publish Test", "Temporary workflow publisher test.", JSON.stringify([])],
    );
    await pool.execute(
      "INSERT INTO workflow_templates (id, service_id, version, name, is_active) VALUES (?, ?, 1, ?, TRUE)",
      [initialTemplateId, serviceId, "Initial template"],
    );
    await pool.execute(
      "INSERT INTO workflow_template_steps (id, template_id, position, title, officer_role) VALUES (?, ?, 1, ?, ?)",
      [randomUUID(), initialTemplateId, "Initial review", "intake_officer"],
    );

    const command = spawnSync(process.execPath, [fileURLToPath(new URL("./configure-workflow.js", import.meta.url))], {
      encoding: "utf8",
      env: {
        ...process.env,
        WORKFLOW_SERVICE_SLUG: slug,
        WORKFLOW_NAME: "Published test template",
        WORKFLOW_STEPS_JSON: JSON.stringify([
          { title: "Intake", officerRole: "intake_officer" },
          { title: "Final review", officerRole: "approving_officer" },
        ]),
      },
    });
    assert.equal(command.status, 0, command.stderr || command.stdout);

    const [templates] = await pool.execute(
      "SELECT version, is_active FROM workflow_templates WHERE service_id = ? ORDER BY version",
      [serviceId],
    );
    assert.deepEqual(templates, [{ version: 1, is_active: 0 }, { version: 2, is_active: 1 }]);
    const [publishedSteps] = await pool.execute(
      `SELECT step.title, step.officer_role FROM workflow_template_steps step
       JOIN workflow_templates template ON template.id = step.template_id
       WHERE template.service_id = ? AND template.version = 2 ORDER BY step.position`,
      [serviceId],
    );
    assert.deepEqual(publishedSteps, [
      { title: "Intake", officer_role: "intake_officer" },
      { title: "Final review", officer_role: "approving_officer" },
    ]);
  } finally {
    await pool.execute(
      `DELETE FROM workflow_template_steps WHERE template_id IN
       (SELECT id FROM workflow_templates WHERE service_id = ?)`,
      [serviceId],
    );
    await pool.execute("DELETE FROM workflow_templates WHERE service_id = ?", [serviceId]);
    await pool.execute("DELETE FROM service_catalog WHERE id = ?", [serviceId]);
  }
});

test("rerunning seeds preserves the operator-published workflow version", async () => {
  const [[service]] = await pool.execute("SELECT id FROM service_catalog WHERE slug = 'benefits-support'");
  assert.ok(service);
  const [[activeTemplate]] = await pool.execute(
    "SELECT version FROM workflow_templates WHERE service_id = ? AND is_active = TRUE ORDER BY version DESC LIMIT 1",
    [service.id],
  );
  const baselineVersion = Number(activeTemplate.version);
  const publishedVersion = baselineVersion + 1;

  try {
    const publish = spawnSync(process.execPath, [fileURLToPath(new URL("./configure-workflow.js", import.meta.url))], {
      encoding: "utf8",
      env: {
        ...process.env,
        WORKFLOW_SERVICE_SLUG: "benefits-support",
        WORKFLOW_NAME: "Seed preservation test",
        WORKFLOW_STEPS_JSON: JSON.stringify([{ title: "Preservation review", officerRole: "intake_officer" }]),
      },
    });
    assert.equal(publish.status, 0, publish.stderr || publish.stdout);

    const seed = spawnSync(process.execPath, [fileURLToPath(new URL("./seed.js", import.meta.url))], { encoding: "utf8" });
    assert.equal(seed.status, 0, seed.stderr || seed.stdout);
    const [[activeAfterSeed]] = await pool.execute(
      "SELECT version FROM workflow_templates WHERE service_id = ? AND is_active = TRUE ORDER BY version DESC LIMIT 1",
      [service.id],
    );
    assert.equal(Number(activeAfterSeed.version), publishedVersion);
  } finally {
    const [[testTemplate]] = await pool.execute(
      "SELECT id FROM workflow_templates WHERE service_id = ? AND version = ?",
      [service.id, publishedVersion],
    );
    if (testTemplate) {
      await pool.execute("DELETE FROM workflow_template_steps WHERE template_id = ?", [testTemplate.id]);
      await pool.execute("DELETE FROM workflow_templates WHERE id = ?", [testTemplate.id]);
    }
    await pool.execute("UPDATE workflow_templates SET is_active = TRUE WHERE service_id = ? AND version = ?", [service.id, baselineVersion]);
  }
});