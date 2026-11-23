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
