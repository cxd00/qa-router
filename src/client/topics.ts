export {};
const REQUIRED_SELECTIONS = 5;

// Placeholder topics for now.
const TOPICS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

const params = new URLSearchParams(window.location.search);
const participantId = params.get("participantId") ?? "";
const scenarioNumber = params.get("scenarioNumber") ?? "";

const list = document.getElementById("topic-list") as HTMLElement;
const submitButton = document.getElementById("submit") as HTMLButtonElement;
const countEl = document.getElementById("count") as HTMLElement;
const errorEl = document.getElementById("error") as HTMLElement;

const selected = new Set<string>();

for (const topic of TOPICS) {
  const label = document.createElement("label");

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.value = topic;

  checkbox.addEventListener("change", () => {
    if (checkbox.checked) {
      selected.add(topic);
    } else {
      selected.delete(topic);
    }
    updateUI();
  });

  label.appendChild(checkbox);
  label.append(` ${topic}`);
  list.appendChild(label);
}

function updateUI(): void {
  countEl.textContent = `${selected.size} / ${REQUIRED_SELECTIONS} selected`;
  submitButton.disabled = selected.size !== REQUIRED_SELECTIONS;
}

submitButton.addEventListener("click", async () => {
  errorEl.textContent = "";

  const response = await fetch("/api/topics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      participantId,
      scenarioNumber,
      topics: Array.from(selected),
    }),
  });

  if (!response.ok) {
    const body = await response.json();
    errorEl.textContent = body.error ?? "Something went wrong.";
    return;
  }

  const nextParams = new URLSearchParams({
    participantId,
    scenarioNumber,
    topics: Array.from(selected).join(","),
  });
  window.location.href = `/chat-hub.html?${nextParams.toString()}`;
});

updateUI();
