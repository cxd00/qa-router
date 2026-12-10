import { LOGIN_FIELDS } from "./loginFields.js";

const form = document.getElementById("login-form") as HTMLFormElement;
const errorEl = document.getElementById("error") as HTMLElement;

// Build the form inputs from LOGIN_FIELDS so new fields don't need HTML changes.
for (const field of LOGIN_FIELDS) {
  const label = document.createElement("label");
  label.textContent = field.label;
  label.htmlFor = field.id;

  const input = document.createElement("input");
  input.type = field.type;
  input.id = field.id;
  input.name = field.id;
  input.required = field.required;
  if (field.pattern) {
    input.pattern = field.pattern;
    input.inputMode = "numeric";
    input.title = field.patternMessage ?? "";
  }

  form.insertBefore(input, form.querySelector("button"));
  form.insertBefore(label, input);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorEl.textContent = "";

  const values: Record<string, string> = {};
  for (const field of LOGIN_FIELDS) {
    const input = document.getElementById(field.id) as HTMLInputElement;
    values[field.id] = input.value;
  }

  const response = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(values),
  });

  if (!response.ok) {
    const body = await response.json();
    errorEl.textContent = body.error ?? "Something went wrong.";
    return;
  }

  const params = new URLSearchParams({
    participantId: values.participantId,
    scenarioNumber: values.scenarioNumber,
  });
  window.location.href = `/topics.html?${params.toString()}`;
});
