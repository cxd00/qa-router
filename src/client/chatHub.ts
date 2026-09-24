export {};
const TURN_LIMIT = 10;
const CARD_COUNT = 5;

interface Candidate {
  subpromptNumber: number;
  text: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

const params = new URLSearchParams(window.location.search);
const participantId = params.get("participantId") ?? "";
const scenarioNumber = params.get("scenarioNumber") ?? "";
const topics = (params.get("topics") ?? "").split(",").filter(Boolean);

const startButtonsEl = document.getElementById("start-buttons") as HTMLElement;
const endChatButton = document.getElementById("end-chat") as HTMLButtonElement;
const messagesEl = document.getElementById("messages") as HTMLElement;
const messageBox = document.getElementById("message-box") as HTMLInputElement;
const sendButton = document.getElementById("send") as HTMLButtonElement;
const cardsEl = document.getElementById("cards") as HTMLElement;
const commentSectionEl = document.getElementById("comment-section") as HTMLElement;
const commentBox = document.getElementById("comment-box") as HTMLTextAreaElement;
const commentSubmitButton = document.getElementById("comment-submit") as HTMLButtonElement;
const modalOverlay = document.getElementById("modal-overlay") as HTMLElement;
const modalText = document.getElementById("modal-text") as HTMLElement;
const modalButton = document.getElementById("modal-button") as HTMLButtonElement;

const topicStatus = new Map<string, "not_started" | "completed">();
for (const topic of topics) {
  topicStatus.set(topic, "not_started");
}

let activeTopic: string | null = null;
let turnCount = 0;
let conversation: ChatMessage[] = [];

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function renderStartButtons(): void {
  startButtonsEl.innerHTML = "";
  topics.forEach((topic, index) => {
    const button = document.createElement("button");
    const status = topicStatus.get(topic);
    button.textContent = `Start Chat ${index + 1}${status === "completed" ? " (done)" : ""}`;
    button.disabled = status === "completed" || activeTopic !== null;
    button.addEventListener("click", () => startChat(topic));
    startButtonsEl.appendChild(button);
  });
}

function renderMessages(): void {
  messagesEl.innerHTML = "";
  for (const message of conversation) {
    const bubble = document.createElement("div");
    bubble.className = `bubble ${message.role}`;
    bubble.textContent = message.text;
    messagesEl.appendChild(bubble);
  }
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderCards(candidates: Candidate[] | null): void {
  cardsEl.innerHTML = "";
  for (let i = 0; i < CARD_COUNT; i++) {
    const card = document.createElement("div");
    card.className = "card";

    if (candidates) {
      const candidate = candidates[i];
      const content = document.createElement("div");
      content.className = "card-content";
      content.textContent = candidate.text;

      const selectButton = document.createElement("button");
      selectButton.textContent = "Select";
      selectButton.addEventListener("click", () => selectCandidate(candidate));

      card.appendChild(content);
      card.appendChild(selectButton);
    }

    cardsEl.appendChild(card);
  }
}

function setInputEnabled(enabled: boolean): void {
  messageBox.disabled = !enabled;
  sendButton.disabled = !enabled;
}

function showCommentSection(): void {
  commentSectionEl.classList.remove("hidden");
  commentBox.value = "";
  commentBox.focus();
}

function hideCommentSection(): void {
  commentSectionEl.classList.add("hidden");
  commentBox.value = "";
}

async function startChat(topic: string): Promise<void> {
  if (activeTopic !== null) return;

  activeTopic = topic;
  turnCount = 0;
  conversation = [];
  renderMessages();
  renderStartButtons();
  endChatButton.disabled = false;
  hideCommentSection();

  await fetch("/api/chat/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic }),
  });

  await generateCandidates();
}

async function generateCandidates(): Promise<void> {
  setInputEnabled(false);
  const turn = turnCount + 1;

  const response = await fetch("/api/chat/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic: activeTopic, turn }),
  });
  const body = await response.json();

  renderCards(shuffle(body.candidates as Candidate[]));
}

async function selectCandidate(candidate: Candidate): Promise<void> {
  turnCount += 1;

  await fetch("/api/chat/select", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      participantId,
      scenarioNumber,
      topic: activeTopic,
      turn: turnCount,
      subpromptNumber: candidate.subpromptNumber,
      text: candidate.text,
    }),
  });

  conversation.push({ role: "assistant", text: candidate.text });
  renderMessages();
  renderCards(null);

  if (turnCount >= TURN_LIMIT) {
    await endChat("turn_limit");
    return;
  }

  showCommentSection();
}

async function submitComment(): Promise<void> {
  const text = commentBox.value.trim();
  if (!text || activeTopic === null) return;

  await fetch("/api/chat/comment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic: activeTopic, turn: turnCount, text }),
  });

  hideCommentSection();
  setInputEnabled(true);
  messageBox.focus();
}

async function sendMessage(): Promise<void> {
  const text = messageBox.value.trim();
  if (!text || activeTopic === null) return;

  await fetch("/api/chat/message", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic: activeTopic, turn: turnCount, text }),
  });

  conversation.push({ role: "user", text });
  renderMessages();
  messageBox.value = "";

  await generateCandidates();
}

async function endChat(reason: string): Promise<void> {
  if (activeTopic === null) return;

  await fetch("/api/chat/end", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic: activeTopic, reason }),
  });

  topicStatus.set(activeTopic, "completed");
  activeTopic = null;
  renderCards(null);
  hideCommentSection();
  setInputEnabled(false);
  endChatButton.disabled = true;
  renderStartButtons();

  showEndOfChatModal();
}

function showEndOfChatModal(): void {
  const remaining = topics.some((topic) => topicStatus.get(topic) === "not_started");

  if (remaining) {
    modalText.textContent = "Chat finished. Please click another Start Chat button to continue.";
    modalButton.textContent = "OK";
    modalButton.onclick = () => modalOverlay.classList.add("hidden");
  } else {
    modalText.textContent = "All chats are complete. Click continue to finish the study.";
    modalButton.textContent = "Continue";
    modalButton.onclick = () => {
      const finalParams = new URLSearchParams({ participantId, scenarioNumber });
      window.location.href = `/email.html?${finalParams.toString()}`;
    };
  }

  modalOverlay.classList.remove("hidden");
}

endChatButton.addEventListener("click", () => endChat("manual"));
commentSubmitButton.addEventListener("click", submitComment);
sendButton.addEventListener("click", sendMessage);
messageBox.addEventListener("keydown", (event) => {
  if (event.key === "Enter") sendMessage();
});

renderStartButtons();
renderCards(null);
