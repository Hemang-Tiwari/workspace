# Candidate Environment Guide

This guide covers the interview environment created by `start.sh` and this Civic Services project. It is intended to keep the IDE, React app, API, and MySQL database easy to start and troubleshoot.

## 1. Know the URLs and ports

`start.sh <candidate_name>` prints three values when it starts:

- **IDE URL:** `http://<VM-IP>:<IDE_PORT>`
- **React app URL:** `http://<VM-IP>:<APP_PORT>`
- **Database host:** `<candidate_name>-db`, port `3306` inside the Docker network

For this project, Vite listens inside the IDE container on port `5173`, matching the compose mapping `${APP_PORT}:5173`. Open the printed React app URL directly. Do not use the generated starter's old `frontend/` instructions or a hard-coded `/proxy/8446/` URL for this project.

For reliable hot-module reload through the published app port, add this line to the IDE service's `environment` block in the compose-file template inside `start.sh`, alongside `PASSWORD`:

```yaml
- APP_PORT=${APP_PORT}
```

The Vite config uses that value as the browser-facing HMR port. If this line is absent, Vite falls back to detecting the browser origin.

## 2. Install and configure the project

Work from the project root, `/config/workspace`. This repo's `package.json` is at the root; do not `cd frontend`.

```bash
npm install
cp .env.example .env
```

Edit `.env` for the candidate-specific database hostname printed by `start.sh`:

```dotenv
DATABASE_URL=mysql://developer:devpass@<candidate_name>-db:3306/taskdb
AUTH_SECRET=<a-private-random-secret>
COOKIE_SECURE=false
PAYMENT_MODE=sandbox
```

Replace the placeholders before running the app. Generate a secret with:

```bash
node -e 'console.log(require("node:crypto").randomBytes(48).toString("base64url"))'
```

Keep `.env` private; it is ignored by Git. Inside Docker, use `<candidate_name>-db`, not `localhost` and not the externally mapped database port.

Create the schema and initial services/workflows:

```bash
npm run db:migrate
npm run db:seed
```

Both commands are safe to rerun. Seeding updates the service form catalog without replacing workflow versions published by an operator.

## 3. Start the full stack

Run one development command from the project root:

```bash
npm run dev
```

This starts the React/Vite server on container port `5173` and the API on internal port `3001`. Vite proxies `/api` to the API, so candidates do not need to publish port `3001` separately. The API connects to MySQL using `DATABASE_URL`.

Open the **React app URL printed by `start.sh`**, not `localhost` in your computer's browser. The browser should display the Civic Services catalog.

Check the app/API/database connection from the integrated terminal:

```bash
curl http://localhost:5173/api/health
```

Expected response:

```json
{"status":"ok","database":"connected"}
```

Do not start a second copy of `npm run dev` while the first one is still running. Vite uses `strictPort`; if port `5173` is already in use, check whether the app is already running before stopping any process. A duplicate start can make `concurrently` stop both the API and frontend.

## 4. Set up officer accounts

Citizens register through the portal. Officer accounts must be provisioned by an operator; public registration cannot create officer access. Create one active officer for each role, using a private password of at least 12 characters:

```bash
OFFICER_EMAIL=intake@example.test \
OFFICER_NAME="Intake Officer" \
OFFICER_ROLE=intake_officer \
OFFICER_PASSWORD="<private-password>" \
npm run create:officer
```

Repeat with roles `case_officer` and `approving_officer` and unique email addresses. Successful sandbox payments need an active intake officer to enter review; completing the full workflow needs all three roles.

## 5. Try the application flow

1. Register a citizen account and open a service.
2. Fill in the service-specific form and continue to the sandbox payment screen.
3. Choose **Simulate failure** to check the saved failure and retry path, or **Simulate success** to submit it for review. No real payment is made; seeded service fees are `$0`.
4. Sign in as each officer and process the item in the review queue. Approve, reject, request changes, or return it to the previous officer.
5. Sign back in as the citizen to track the activity and review timeline. Final approval generates a downloadable certificate PDF.

Run the checks before committing changes:

```bash
npm run test:unit
npm run test:integration
npm run build
```

The integration tests use the configured MySQL database and clean up their temporary records.

## 6. View MySQL data

The workspace includes a SQLTools connection profile. For a different candidate, change its `server` value in `.vscode/settings.json` to `<candidate_name>-db`; its password mode should remain `Ask on connect`. Enter the development password when prompted.

This interview IDE is served over HTTP. SQLTools' Results webview may be blank because VS Code webviews require a secure browser context (`crypto.subtle`). This is an IDE hosting limitation, not a MySQL/query failure. Use the integrated terminal for reliable results:

```bash
mysql -h <candidate_name>-db -P 3306 -u developer -p --table taskdb
```

Enter the development database password when prompted, then run SQL at the MySQL prompt. To execute a saved SQL file:

```bash
mysql -h <candidate_name>-db -P 3306 -u developer -p --table taskdb < "Civic Services MySQL.session.sql"
```

## Troubleshooting

- **React page does not load:** use the `React app URL` printed by `start.sh`. Confirm Vite says it is ready on `5173`. Do not use the old `/proxy/8446/` address with this port-mapped setup.
- **`Port 5173 is already in use`:** an app process may already be running. Check the existing page and `/api/health` before starting another copy.
- **API reports a database error:** confirm `.env` uses the exact `<candidate_name>-db` hostname and port `3306`; the app container should not use `localhost` for MySQL.
- **Officer submission says no officer is available:** create the missing active officer role with `npm run create:officer`.
- **SQLTools says password is missing:** the connection must use `usePassword: "Ask on connect"`; enter the password in the prompt. Never save it in this file or commit it.
- **SQLTools Results is blank over HTTP:** run the query with the MySQL terminal client above, or have the environment administrator serve code-server over HTTPS.
- **Do not run `docker compose down -v` to fix an app issue:** `-v` deletes the database volume and its candidate data.

## Environment Prerequisites

The supplied Dockerfile already provides Node.js/npm and the MySQL CLI, and installs the SQLTools/MySQL extensions through `start.sh`. This project declares its application libraries in `package.json` and `package-lock.json`; `npm install` installs them. No additional global npm package is required for this workflow.