import fs from "fs";
import path from "path";

const OPTIONS_FILE = path.join(__dirname, "..", "prompts", "card_options.txt");

// Joins a card's selected options in the CSV log, so no option may contain it.
export const OPTION_SEPARATOR = "; ";

// Options participants can tick on each card: one per line, shown in file order. Read at startup.
function loadCardOptions(): string[] {
  const options = fs
    .readFileSync(OPTIONS_FILE, "utf8")
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (options.length === 0) throw new Error(`${OPTIONS_FILE} has no options.`);
  if (new Set(options).size !== options.length) throw new Error(`${OPTIONS_FILE} lists an option twice.`);
  const invalid = options.find((option) => option.includes(";"));
  if (invalid) throw new Error(`${OPTIONS_FILE}: "${invalid}" must not contain a semicolon.`);
  return options;
}

export const CARD_OPTIONS: string[] = loadCardOptions();
