# Welcome to your Interview Environment, hemang! 👋

## 🤖 AI Assistant Setup (Continue)
- Click the **Continue** icon on the left sidebar.
- Enter your Anthropic, OpenAI, or free Google Gemini API key in the Settings (Gear icon) to use it.

## ⚛️ React Frontend (Vite)
A React starter app is ready in the `frontend/` folder with dependencies already installed.

1. Open a terminal in the IDE (`Ctrl + \``).
2. Run:
   ```bash
   cd frontend
   npm run dev
   ```
3. Open the app in your browser at: **http://<VM-IP>:8446**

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
