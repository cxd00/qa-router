// Gemini on Vertex AI, authenticated with a service-account JSON key file.
// Configure with environment variables (all optional):
//   GOOGLE_APPLICATION_CREDENTIALS  path to the key file (default: credentials/vertex-key.json)
//   GOOGLE_CLOUD_PROJECT            project ID (default: project_id from the key file)
//   GOOGLE_CLOUD_LOCATION           Vertex region (default: global)
//   GEMINI_MODEL                    model ID (default: DEFAULT_MODEL)
import fs from "fs";
import path from "path";
import { GoogleGenAI, Content } from "@google/genai";

const DEFAULT_MODEL = "gemini-3.7-flash";
const DEFAULT_KEY_FILE = path.join(__dirname, "..", "credentials", "vertex-key.json");
const DEFAULT_LOCATION = "global";
const MAX_ATTEMPTS = 2;

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

let client: GoogleGenAI | null = null;

// Created on first use so the server still starts when the key file is missing.
function getClient(): GoogleGenAI {
  if (client) return client;

  const keyFile = path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS || DEFAULT_KEY_FILE);
  if (!fs.existsSync(keyFile)) {
    throw new Error(`Vertex key file not found at ${keyFile}. Set GOOGLE_APPLICATION_CREDENTIALS.`);
  }

  let project = process.env.GOOGLE_CLOUD_PROJECT;
  if (!project) {
    project = JSON.parse(fs.readFileSync(keyFile, "utf8")).project_id;
    if (!project) {
      throw new Error(`No project_id in ${keyFile}. Set GOOGLE_CLOUD_PROJECT.`);
    }
  }

  client = new GoogleGenAI({
    vertexai: true,
    project,
    location: process.env.GOOGLE_CLOUD_LOCATION || DEFAULT_LOCATION,
    googleAuthOptions: {
      keyFile,
      scopes: ["https://www.googleapis.com/auth/cloud-platform"],
    },
  });
  return client;
}

function toGeminiContents(history: ChatMessage[]): Content[] {
  return history.map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.text }],
  }));
}

async function callGemini(systemPrompt: string, history: ChatMessage[]): Promise<string> {
  const response = await getClient().models.generateContent({
    model: process.env.GEMINI_MODEL || DEFAULT_MODEL,
    contents: toGeminiContents(history),
    config: { systemInstruction: systemPrompt },
  });

  const text = response.text?.trim();
  if (!text) {
    const reason = response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason ?? "unknown";
    throw new Error(`Gemini returned no text (reason: ${reason}).`);
  }
  return text;
}

export async function generateResponse(systemPrompt: string, history: ChatMessage[]): Promise<string> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await callGemini(systemPrompt, history);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
