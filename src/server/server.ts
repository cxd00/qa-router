import express from "express";
import fs from "fs";
import path from "path";
import { TOPICS, SUBPROMPTS, findTopic, topicPrompt } from "./topicPrompts";
import { generateResponse, ChatMessage } from "./llm";
import { appendLogRow } from "./csvLog";
import { CARD_OPTIONS, OPTION_SEPARATOR } from "./cardOptions";

const app = express();
const PORT = 3000;
const DATA_DIR = path.join(__dirname, "..", "data");

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// The participant ID and scenario number become a folder name under data/, so only digits are
// allowed: anything else (e.g. "../") could create files outside it. Every POST endpoint uses both.
const DIGITS = /^[0-9]+$/;
app.use("/api", (req, res, next) => {
  if (req.method !== "POST") {
    next();
    return;
  }
  const { participantId, scenarioNumber } = req.body ?? {};
  if (!DIGITS.test(String(participantId ?? "")) || !DIGITS.test(String(scenarioNumber ?? ""))) {
    res.status(400).json({ error: "Participant ID and scenario number must be numbers only." });
    return;
  }
  next();
});

function sessionFolder(participantId: string, scenarioNumber: string): string {
  return path.join(DATA_DIR, `${participantId}_${scenarioNumber}`);
}

function topicLogPath(participantId: string, scenarioNumber: string, topic: string): string {
  return path.join(sessionFolder(participantId, scenarioNumber), `${topic}.csv`);
}

app.post("/api/session", (req, res) => {
  const { participantId, scenarioNumber } = req.body;

  if (!participantId || !scenarioNumber) {
    res.status(400).json({ error: "Participant ID and scenario number are required." });
    return;
  }

  const folder = sessionFolder(participantId, scenarioNumber);
  fs.mkdirSync(folder, { recursive: true });
  res.json({ ok: true });
});

app.get("/api/topics", (_req, res) => {
  res.json({ topics: TOPICS });
});

// Every chat endpoint names a topic, which also becomes a data file name, so only known IDs get through.
app.use("/api/chat", (req, res, next) => {
  if (!findTopic(req.body?.topic)) {
    res.status(400).json({ error: "Unknown topic." });
    return;
  }
  next();
});

app.post("/api/topics", (req, res) => {
  const { participantId, scenarioNumber, topics } = req.body;

  if (!participantId || !scenarioNumber || !Array.isArray(topics)) {
    res.status(400).json({ error: "Participant ID, scenario number, and topics are required." });
    return;
  }
  if (!topics.every((topic) => findTopic(topic))) {
    res.status(400).json({ error: "Unknown topic." });
    return;
  }

  const folder = sessionFolder(participantId, scenarioNumber);
  if (!fs.existsSync(folder)) {
    res.status(400).json({ error: "Session folder not found. Please log in again." });
    return;
  }

  for (const topic of topics) {
    fs.writeFileSync(path.join(folder, `${topic}.csv`), "");
  }

  res.json({ ok: true });
});

app.post("/api/chat/start", (req, res) => {
  const { participantId, scenarioNumber, topic } = req.body;

  if (!participantId || !scenarioNumber || !topic) {
    res.status(400).json({ error: "Participant ID, scenario number, and topic are required." });
    return;
  }

  appendLogRow(topicLogPath(participantId, scenarioNumber, topic), { event: "chat_started" });
  res.json({ ok: true });
});

function parseHistory(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value)) return null;
  const history: ChatMessage[] = [];
  for (const entry of value) {
    if (!entry || (entry.role !== "user" && entry.role !== "assistant") || typeof entry.text !== "string") {
      return null;
    }
    history.push({ role: entry.role, text: entry.text });
  }
  return history;
}

app.post("/api/chat/generate", async (req, res) => {
  const { participantId, scenarioNumber, topic, turn } = req.body;
  const history = parseHistory(req.body.conversation ?? []);

  if (!participantId || !scenarioNumber || !topic || !turn) {
    res.status(400).json({ error: "Participant ID, scenario number, topic, and turn are required." });
    return;
  }
  if (!history) {
    res.status(400).json({ error: "Conversation must be a list of { role, text } messages." });
    return;
  }
  // The participant answers the topic first, and each generation replies to their latest message.
  if (history.length === 0 || history[0].role !== "user" || history[history.length - 1].role !== "user") {
    res.status(400).json({ error: "Conversation must start and end with a participant message." });
    return;
  }

  const goalPrompt = topicPrompt(findTopic(topic)!);
  const logPath = topicLogPath(participantId, scenarioNumber, topic);

  try {
    // One Gemini call per strategy prompt, all with the same conversation history.
    const candidates = await Promise.all(
      SUBPROMPTS.map(async (subprompt) => ({
        subpromptNumber: subprompt.number,
        text: await generateResponse(`${subprompt.text}\n\n${goalPrompt}`, history),
      }))
    );

    appendLogRow(logPath, { event: "candidates_generated", turn });
    res.json({ candidates, options: CARD_OPTIONS });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Generation failed (topic ${topic}, turn ${turn}):`, message);
    appendLogRow(logPath, { event: "generation_failed", turn, message });
    res.status(502).json({ error: "Could not generate responses." });
  }
});

interface CardRating {
  subpromptNumber: number;
  options: string[];
}

// Every card needs at least one selected option.
function isRatingList(value: unknown): value is CardRating[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (entry) =>
        typeof entry?.subpromptNumber === "number" &&
        Array.isArray(entry.options) &&
        entry.options.length > 0 &&
        entry.options.every((option: unknown) => typeof option === "string" && option !== "")
    )
  );
}

app.post("/api/chat/select", (req, res) => {
  const { participantId, scenarioNumber, topic, turn, subpromptNumber, text, ratings } = req.body;

  // subpromptNumber can be 0 (prompts/0_vanilla.md), so check for presence rather than truthiness.
  if (!participantId || !scenarioNumber || !topic || !turn || subpromptNumber === undefined || subpromptNumber === null) {
    res.status(400).json({ error: "Missing required fields." });
    return;
  }
  if (!isRatingList(ratings)) {
    res.status(400).json({ error: "Every card needs at least one option selected." });
    return;
  }

  appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
    event: "assistant_selected",
    turn,
    role: "assistant",
    subpromptNumber,
    message: text,
  });

  for (const rating of ratings) {
    appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
      event: "card_vote",
      turn,
      role: "participant",
      subpromptNumber: rating.subpromptNumber,
      message: rating.options.join(OPTION_SEPARATOR),
    });
  }

  res.json({ ok: true });
});

app.post("/api/chat/comment", (req, res) => {
  const { participantId, scenarioNumber, topic, turn, text } = req.body;

  if (!participantId || !scenarioNumber || !topic || !turn) {
    res.status(400).json({ error: "Missing required fields." });
    return;
  }

  appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
    event: "comment",
    turn,
    message: text,
  });

  res.json({ ok: true });
});

app.post("/api/chat/message", (req, res) => {
  const { participantId, scenarioNumber, topic, turn, text } = req.body;

  if (!participantId || !scenarioNumber || !topic || !turn) {
    res.status(400).json({ error: "Missing required fields." });
    return;
  }

  appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
    event: "user_message",
    turn,
    role: "user",
    message: text,
  });

  res.json({ ok: true });
});

app.post("/api/chat/end", (req, res) => {
  const { participantId, scenarioNumber, topic, reason } = req.body;

  if (!participantId || !scenarioNumber || !topic) {
    res.status(400).json({ error: "Missing required fields." });
    return;
  }

  appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
    event: "chat_ended",
    message: reason,
  });

  res.json({ ok: true });
});

app.post("/api/email", (req, res) => {
  const { participantId, scenarioNumber, email } = req.body;

  if (!participantId || !scenarioNumber || !email) {
    res.status(400).json({ error: "Participant ID, scenario number, and email are required." });
    return;
  }

  const folder = sessionFolder(participantId, scenarioNumber);
  if (!fs.existsSync(folder)) {
    res.status(400).json({ error: "Session folder not found. Please log in again." });
    return;
  }

  appendLogRow(path.join(folder, "email.csv"), { event: "email_submitted", message: email });
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
