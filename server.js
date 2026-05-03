const express = require("express");
const dotenv = require("dotenv");
const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const fs = require("fs");
const path = require("path");

dotenv.config();

const app = express();
const port = Number(process.env.BACKEND_PORT || 5000);

app.use(express.json({ limit: "30mb" }));

// ─── JSON File Database ──────────────────────────────────────────────────────
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const ACTIVITY_FILE = path.join(DATA_DIR, "activity.json");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, "[]", "utf8");
if (!fs.existsSync(ACTIVITY_FILE)) fs.writeFileSync(ACTIVITY_FILE, "[]", "utf8");

const readJSON = (filePath) => {
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); }
  catch { return []; }
};
const writeJSON = (filePath, data) => {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
};

const SALT_ROUNDS = 10;

const toTextOutput = (responseData) => {
  const rawContent = responseData?.choices?.[0]?.message?.content;
  if (typeof rawContent === "string") {
    return rawContent;
  }
  if (Array.isArray(rawContent)) {
    return rawContent
      .filter((item) => item?.type === "text" && item?.text)
      .map((item) => item.text)
      .join("\n");
  }
  return "";
};

app.get("/api/health", (_req, res) => {
  const users = readJSON(USERS_FILE);
  const activity = readJSON(ACTIVITY_FILE);
  res.json({ ok: true, service: "mediguide-backend", totalUsers: users.length, totalActivity: activity.length });
});

app.post("/api/auth/signup", async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password)
    return res.status(400).json({ error: "Name, email, and password are required." });

  const users = readJSON(USERS_FILE);
  if (users.find((u) => u.email.toLowerCase() === email.toLowerCase()))
    return res.status(409).json({ error: "email_exists" });

  const hashed = await bcrypt.hash(password, SALT_ROUNDS);
  const newUser = {
    id: uuidv4(), name: name.trim(),
    email: email.toLowerCase().trim(), password: hashed,
    createdAt: new Date().toISOString(), lastLoginAt: new Date().toISOString(), visitCount: 1,
  };
  users.push(newUser);
  writeJSON(USERS_FILE, users);
  const { password: _, ...safe } = newUser;
  return res.status(201).json({ user: safe, token: safe.id });
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password)
    return res.status(400).json({ error: "Email and password are required." });

  const users = readJSON(USERS_FILE);
  const idx = users.findIndex((u) => u.email.toLowerCase() === email.toLowerCase());
  if (idx === -1) return res.status(401).json({ error: "invalid_credentials" });

  const ok = await bcrypt.compare(password, users[idx].password);
  if (!ok) return res.status(401).json({ error: "invalid_credentials" });

  users[idx].lastLoginAt = new Date().toISOString();
  users[idx].visitCount = (users[idx].visitCount || 0) + 1;
  writeJSON(USERS_FILE, users);
  const { password: _, ...safe } = users[idx];
  return res.json({ user: safe, token: safe.id });
});

app.post("/api/activity", (req, res) => {
  const { userId, feature, language } = req.body || {};
  if (!feature) return res.status(400).json({ error: "feature is required." });
  const activity = readJSON(ACTIVITY_FILE);
  activity.push({ id: uuidv4(), userId: userId || "guest", feature, language: language || "english", timestamp: new Date().toISOString() });
  writeJSON(ACTIVITY_FILE, activity);
  return res.json({ ok: true });
});

app.get("/api/admin/stats", (_req, res) => {
  const users = readJSON(USERS_FILE);
  const activity = readJSON(ACTIVITY_FILE);
  const featureCounts = activity.reduce((a, l) => { a[l.feature] = (a[l.feature] || 0) + 1; return a; }, {});
  const languageCounts = activity.reduce((a, l) => { a[l.language] = (a[l.language] || 0) + 1; return a; }, {});
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  return res.json({
    totalRegisteredUsers: users.length,
    totalGuestSessions: activity.filter((a) => a.userId === "guest").length,
    totalQueries: activity.length,
    recentQueries7Days: activity.filter((a) => a.timestamp >= sevenDaysAgo).length,
    featureCounts,
    languageCounts,
    recentUsers: users
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 10)
      .map(({ id, name, email, createdAt, lastLoginAt, visitCount }) => ({ id, name, email, createdAt, lastLoginAt, visitCount })),
  });
});

app.post("/api/chat", async (req, res) => {
  const apiKey = process.env.BOB_API_KEY;
  const baseUrl = (process.env.BOB_BASE_URL || "https://api.bob.ai/v1").replace(/\/$/, "");
  const model = process.env.BOB_MODEL || "GPT-oss-20B";
  const userHeader = process.env.BOB_USER || "mediguide-backend-user";
  const apiKeyHeader = process.env.BOB_API_KEY_HEADER || "Authorization";
  const apiKeyPrefix = process.env.BOB_API_KEY_PREFIX ?? "Bearer";
  const chatPath = process.env.BOB_CHAT_PATH || "/chat/completions";
  const includeUserHeader = process.env.BOB_SEND_USER_HEADER !== "false";

  if (!apiKey) {
    return res.status(500).json({
      error: "Backend configuration error: BOB_API_KEY is missing in .env",
    });
  }

  const { systemPrompt, languageInstruction, userContent } = req.body || {};

  if (!userContent) {
    return res.status(400).json({ error: "Missing userContent in request body." });
  }

  const payload = {
    model,
    max_completion_tokens: 1000,
    temperature: 0.7,
    messages: [
      {
        role: "system",
        content: `${systemPrompt || "You are a helpful assistant."}\n\n${languageInstruction || ""}`,
      },
      {
        role: "user",
        content: userContent,
      },
    ],
  };

  const headers = {
    "Content-Type": "application/json",
    [apiKeyHeader]: apiKeyPrefix ? `${apiKeyPrefix} ${apiKey}` : apiKey,
  };

  if (includeUserHeader && userHeader) {
    headers.user = userHeader;
  }

  try {
    const response = await fetch(`${baseUrl}${chatPath}`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({
        error: `Upstream API error (${response.status}): ${errorText}`,
      });
    }

    const data = await response.json();
    const text = toTextOutput(data);

    if (!text) {
      return res.status(502).json({
        error: "Upstream API returned no text output.",
      });
    }

    return res.json({ text, raw: data });
  } catch (error) {
    const causeMessage = error?.cause?.message || error?.message || "Unknown network error";

    if (String(causeMessage).includes("ENOTFOUND")) {
      return res.status(503).json({
        error:
          "AI service is currently unreachable from this network. Please verify BOB_BASE_URL in backend .env and try again.",
        detail: causeMessage,
      });
    }

    return res.status(502).json({
      error: `Failed to connect to Bob API: ${causeMessage}`,
    });
  }
});

app.listen(port, () => {
  console.log(`MediGuide backend running on http://localhost:${port}`);
  console.log(`Data directory: ${DATA_DIR}`);
});
