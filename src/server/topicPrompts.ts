import fs from "fs";
import path from "path";

export interface Topic {
  // The idx column; also used in the topics URL parameter and as the data file name (<id>.csv).
  id: string;
  // The topic question shown to the participant and given to the model as their goal.
  text: string;
}

// Added after each strategy prompt so the model knows the participant's goal. The
// participant picked this topic, and their first message is their answer to it.
export function topicPrompt(topic: Topic): string {
  return (
    "The goal or task the user stated at the beginning of this conversation is to explore " +
    `and work through the following question: "${topic.text}"`
  );
}

// Parses CSV text (RFC 4180: quoted fields may hold commas, newlines and "" escapes).
// Throws on a stray or unterminated quote rather than guessing.
function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;
  let line = 1;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  };

  while (i < text.length) {
    const char = text[i];
    if (char === '"' && field === "") {
      const startLine = line;
      i++;
      for (;;) {
        if (i >= text.length) throw new Error(`Unterminated quote starting on line ${startLine}.`);
        if (text[i] === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        if (text[i] === "\n") line++;
        field += text[i++];
      }
      if (i < text.length && text[i] !== "," && text[i] !== "\n" && text[i] !== "\r") {
        throw new Error(`Unexpected text after a closing quote on line ${line}.`);
      }
      continue;
    }
    if (char === '"') throw new Error(`Stray quote inside an unquoted field on line ${line}.`);
    if (char === ",") {
      endField();
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
    } else {
      field += char;
    }
    i++;
  }
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

const PROMPTS_DIR = path.join(__dirname, "..", "prompts");
const TOPICS_FILE = path.join(PROMPTS_DIR, "topics.csv");

// Topics, in file order, from prompts/topics.csv (columns: idx,topic). Read at startup.
function loadTopics(): Topic[] {
  let rows: string[][];
  try {
    rows = parseCsv(fs.readFileSync(TOPICS_FILE, "utf8"));
  } catch (error) {
    throw new Error(`Could not read ${TOPICS_FILE}: ${error instanceof Error ? error.message : error}`);
  }

  const header = (rows.shift() ?? []).map((name) => name.trim().toLowerCase());
  const idColumn = header.indexOf("idx");
  const textColumn = header.indexOf("topic");
  if (idColumn === -1 || textColumn === -1) {
    throw new Error(`${TOPICS_FILE} needs a header row with "idx" and "topic" columns.`);
  }

  const topics: Topic[] = [];
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const id = (row[idColumn] ?? "").trim();
    const text = (row[textColumn] ?? "").trim();
    const where = `${TOPICS_FILE}, data row ${index + 1}`;
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`${where}: idx "${id}" must be letters, digits, - or _.`);
    if (!text) throw new Error(`${where}: topic is empty.`);
    if (seen.has(id)) throw new Error(`${where}: idx "${id}" is used twice.`);
    seen.add(id);
    topics.push({ id, text });
  });

  if (topics.length === 0) throw new Error(`${TOPICS_FILE} has no topics.`);
  return topics;
}

export const TOPICS: Topic[] = loadTopics();
const TOPICS_BY_ID = new Map(TOPICS.map((topic) => [topic.id, topic]));

export function findTopic(id: unknown): Topic | undefined {
  return typeof id === "string" ? TOPICS_BY_ID.get(id) : undefined;
}

export interface Subprompt {
  // Number from the file name prefix (e.g. 0 for 0_vanilla.md); logged as subprompt_number.
  number: number;
  // File name without the number prefix or extension (e.g. "vanilla").
  name: string;
  text: string;
}

const FILE_PATTERN = /^(\d+)_(.+)\.md$/;

// Conversational-strategy prompts, one per file in prompts/ named "<number>_<name>.md".
// Each is followed by the topic prompt; every turn generates one card per file.
function loadSubprompts(): Subprompt[] {
  const subprompts: Subprompt[] = [];
  for (const file of fs.readdirSync(PROMPTS_DIR)) {
    const match = FILE_PATTERN.exec(file);
    if (!match) continue;
    const text = fs.readFileSync(path.join(PROMPTS_DIR, file), "utf8").trim();
    if (!text) throw new Error(`Prompt file ${file} is empty.`);
    subprompts.push({ number: Number(match[1]), name: match[2], text });
  }

  if (subprompts.length === 0) {
    throw new Error(`No prompt files matching <number>_<name>.md found in ${PROMPTS_DIR}.`);
  }
  const numbers = subprompts.map((s) => s.number);
  if (new Set(numbers).size !== numbers.length) {
    throw new Error(`Two prompt files in ${PROMPTS_DIR} share a number prefix.`);
  }
  return subprompts.sort((a, b) => a.number - b.number);
}

export const SUBPROMPTS: Subprompt[] = loadSubprompts();
