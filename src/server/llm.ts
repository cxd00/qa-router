// Placeholder for a real model call. Returns varied lorem ipsum text so
// different prompts are visually distinguishable during testing.
const WORDS = (
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod " +
  "tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam " +
  "quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo " +
  "consequat duis aute irure in reprehenderit voluptate velit esse cillum " +
  "eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident " +
  "sunt culpa qui officia deserunt mollit anim id est laborum"
).split(" ");

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function generateResponse(prompt: string): string {
  const seed = hashString(prompt);
  const wordCount = 40 + (seed % 40);
  const start = seed % WORDS.length;

  const words: string[] = [];
  for (let i = 0; i < wordCount; i++) {
    words.push(WORDS[(start + i) % WORDS.length]);
  }

  const text = words.join(" ") + ".";
  return text.charAt(0).toUpperCase() + text.slice(1);
}
