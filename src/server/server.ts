import express from "express";
import fs from "fs";
import path from "path";
import { TOPIC_PROMPTS, SUBPROMPTS } from "./topicPrompts";
import { generateResponse } from "./llm";
import { appendLogRow } from "./csvLog";

const app = express();
const PORT = 3000;
const DATA_DIR = path.join(__dirname, "..", "data");

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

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

app.post("/api/topics", (req, res) => {
  const { participantId, scenarioNumber, topics } = req.body;

  if (!participantId || !scenarioNumber || !Array.isArray(topics)) {
    res.status(400).json({ error: "Participant ID, scenario number, and topics are required." });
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

app.post("/api/chat/generate", (req, res) => {
  const { participantId, scenarioNumber, topic, turn } = req.body;

  if (!participantId || !scenarioNumber || !topic || !turn) {
    res.status(400).json({ error: "Participant ID, scenario number, topic, and turn are required." });
    return;
  }

  const mainPrompt = TOPIC_PROMPTS[topic] ?? "";
  const candidates = SUBPROMPTS.map((subprompt, index) => ({
    subpromptNumber: index + 1,
    text: generateResponse(`${mainPrompt}\n${subprompt}`),
  }));

  appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
    event: "candidates_generated",
    turn,
  });

  res.json({ candidates });
});

app.post("/api/chat/select", (req, res) => {
  const { participantId, scenarioNumber, topic, turn, subpromptNumber, text, votes } = req.body;

  if (!participantId || !scenarioNumber || !topic || !turn || !subpromptNumber) {
    res.status(400).json({ error: "Missing required fields." });
    return;
  }

  appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
    event: "assistant_selected",
    turn,
    role: "assistant",
    subpromptNumber,
    message: text,
  });

  if (Array.isArray(votes)) {
    for (const entry of votes) {
      appendLogRow(topicLogPath(participantId, scenarioNumber, topic), {
        event: "card_vote",
        turn,
        role: "participant",
        subpromptNumber: entry.subpromptNumber,
        message: String(entry.vote),
      });
    }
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
