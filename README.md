# Welcome to your Interview Environment, hemang! 👋

## 🤖 AI Assistant Setup (Continue)
- Click the **Continue** icon on the left sidebar.
- Enter your Anthropic, OpenAI, or free Google Gemini API key in the Settings (Gear icon) to use it.

## React App (Vite)
The React app is in the workspace root.

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
3. Open the local URL printed by Vite.

## Full-Stack Workflow

The React app is served by Vite and the API runs on port `3001`. Vite proxies `/api` through the existing `/proxy/8446/` workspace route.

1. Copy `.env.example` to `.env`. Set a private `AUTH_SECRET` before using real accounts. The default database URL matches the development MySQL service documented below.
2. Create the tables and seed the service catalog and initial review workflows:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
3. Start both the API and frontend:
   ```bash
   npm run dev
   ```

Citizen accounts are self-registered. Officers must be provisioned by an operator; registration cannot create an officer account. For example:

```bash
OFFICER_EMAIL=intake@example.test \
OFFICER_NAME="Intake Officer" \
OFFICER_ROLE=intake_officer \
OFFICER_PASSWORD="use-a-private-password-of-at-least-12-characters" \
npm run create:officer
```

Valid officer roles are `intake_officer`, `case_officer`, and `approving_officer`. Each configured workflow step is stored in MySQL with its position and required role; submissions are assigned to the least-loaded active officer for the first step. Officers can approve, reject, request citizen changes, or return an application to the prior approved step. Decisions and citizen actions are recorded in the application event history and streamed to open application views.

Operators can publish a new version of a service workflow without changing route logic. Existing applications keep their original workflow snapshot; new applications use the new active version. Every referenced officer role must have at least one active officer before applications using that step can be submitted.

```bash
WORKFLOW_SERVICE_SLUG=benefits-support \
WORKFLOW_NAME="Benefits review v2" \
WORKFLOW_STEPS_JSON='[{"title":"Initial review","officerRole":"intake_officer"},{"title":"Eligibility assessment","officerRole":"case_officer"},{"title":"Final decision","officerRole":"approving_officer"}]' \
npm run workflow:publish
```

All seeded service fees are zero. In development, the sandbox proxy lets a citizen select a simulated success or failure; both outcomes are logged with attempt references, and a failure can be retried. No payment-provider charge is attempted. Sandbox mode is disabled in production. A real payment gateway requires a provider account, credentials, webhook verification, and reconciliation work. Certificates in this environment are generated portal records and PDFs; their legal validity depends on the issuing authority and applicable rules.

Run checks with `npm run test:unit`, `npm run test:integration`, and `npm run build`. The integration test uses the configured MySQL database and removes its temporary records.

## 🗄️ Database Connection (MySQL)
Your database is already running.

**How to view the database visually in the IDE:**
1. Click the **SQLTools** (Database) icon on the left sidebar.
2. Click **Add New Connection** -> Select **MySQL**.
3. Fill in the details:
   - **Connection Name:** InterviewDB
   - **Server Address:** `hemang-db`
   - **Port:** `3306`
   - **Database:** `taskdb`
   - **Username:** `developer`
   - **Password:** `devpass`
4. Click **Save Connection** and then **Connect Now**.

### 🔗 Ready-to-use Connection Strings for your code:
**For .NET:**
```json
"ConnectionStrings": {
  "DefaultConnection": "Server=hemang-db;Port=3306;Database=taskdb;Uid=developer;Pwd=devpass;"
}
```

**For Node.js:**
```text
mysql://developer:devpass@hemang-db:3306/taskdb
```

## 📝 Code Review & Git
A local Git repository is initialized. **GitLens** is installed to help you track changes. Please commit your code regularly so the interviewer can review your progress.
