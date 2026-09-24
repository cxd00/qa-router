export {};
const params = new URLSearchParams(window.location.search);
const participantId = params.get("participantId") ?? "";
const scenarioNumber = params.get("scenarioNumber") ?? "";

const form = document.getElementById("email-form") as HTMLFormElement;
const emailInput = document.getElementById("email") as HTMLInputElement;
const doneEl = document.getElementById("done") as HTMLElement;

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  await fetch("/api/email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, email: emailInput.value }),
  });

  form.classList.add("hidden");
  doneEl.classList.remove("hidden");
});
