export {};
const TURN_LIMIT = 10;
// One card per prompt file in prompts/.
const CARD_COUNT = 5;

interface Candidate {
  subpromptNumber: number;
  text: string;
}

// Selecting this option clears the card's others, and selecting any other clears it.
const EXCLUSIVE_OPTION = "none";

interface CandidateRating {
  subpromptNumber: number;
  options: string[];
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

const params = new URLSearchParams(window.location.search);
const participantId = params.get("participantId") ?? "";
const scenarioNumber = params.get("scenarioNumber") ?? "";
// Participant-facing topic text by topic ID, loaded from the server (prompts/topics.csv).
const topicText = new Map<string, string>();

const topics = (params.get("topics") ?? "").split(",").filter(Boolean);

const startButtonsEl = document.getElementById("start-buttons") as HTMLElement;
const endChatButton = document.getElementById("end-chat") as HTMLButtonElement;
const topicBannerEl = document.getElementById("topic-banner") as HTMLElement;
const messagesEl = document.getElementById("messages") as HTMLElement;
const messageBox = document.getElementById("message-box") as HTMLInputElement;
const DEFAULT_PLACEHOLDER = messageBox.placeholder;
const FIRST_TURN_PLACEHOLDER = "Type your response to the topic above...";
const sendButton = document.getElementById("send") as HTMLButtonElement;
const micButton = document.getElementById("mic") as HTMLButtonElement;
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
let currentCandidates: Candidate[] = [];
let pendingCandidate: Candidate | null = null;
let finalizing = false;
// Options offered on each card, sent by the server with the candidates (prompts/card_options.txt).
let cardOptions: string[] = [];
const selectedOptions = new Map<number, Set<string>>();
const cardEls = new Map<number, HTMLElement>();
let approveButton: HTMLButtonElement | null = null;
let approveTipTimer: number | undefined;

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

function renderTopicBanner(): void {
  if (activeTopic === null) {
    topicBannerEl.classList.add("hidden");
    topicBannerEl.textContent = "";
    return;
  }
  topicBannerEl.textContent = `Topic: ${topicText.get(activeTopic) ?? activeTopic}`;
  topicBannerEl.classList.remove("hidden");
}

function renderMessages(): void {
  messagesEl.innerHTML = "";
  for (const message of conversation) {
    const bubble = document.createElement("div");
    bubble.className = `bubble ${message.role}`;
    bubble.textContent = message.text;
    messagesEl.appendChild(bubble);
  }
  approveButton = null;
  if (pendingCandidate) {
    const bubble = document.createElement("div");
    bubble.className = "bubble assistant pending";
    bubble.textContent = pendingCandidate.text;
    messagesEl.appendChild(bubble);
    messagesEl.appendChild(buildApproveControl());
    refreshApprove();
  }
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function isExclusive(option: string): boolean {
  return option.toLowerCase() === EXCLUSIVE_OPTION;
}

function allRated(): boolean {
  return currentCandidates.length > 0 && currentCandidates.every((c) => (selectedOptions.get(c.subpromptNumber)?.size ?? 0) > 0);
}

function refreshApprove(): void {
  if (!approveButton) return;
  const ready = allRated();
  approveButton.classList.toggle("not-ready", !ready);
  approveButton.setAttribute("aria-disabled", String(!ready));
}

function buildApproveControl(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "approve-wrap";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "approve-check";
  button.textContent = "\u2713";
  button.setAttribute("aria-label", "Confirm this message and save your ratings");

  const tip = document.createElement("div");
  tip.className = "approve-tip";
  tip.setAttribute("role", "tooltip");
  tip.textContent = "Select at least one option for every comment before confirming.";

  button.addEventListener("click", () => {
    if (!allRated()) {
      tip.classList.add("show");
      window.clearTimeout(approveTipTimer);
      approveTipTimer = window.setTimeout(() => tip.classList.remove("show"), 2500);
      return;
    }
    void finalizeSelection();
  });

  approveButton = button;
  wrap.append(button, tip);
  return wrap;
}

function previewCandidate(candidate: Candidate): void {
  if (finalizing) return;
  pendingCandidate = candidate;
  cardEls.forEach((el, number) => el.classList.toggle("selected", number === candidate.subpromptNumber));
  renderMessages();
}

function renderCards(candidates: Candidate[] | null): void {
  cardsEl.innerHTML = "";
  cardsEl.removeAttribute("aria-busy");
  selectedOptions.clear();
  cardEls.clear();
  currentCandidates = candidates ?? [];
  pendingCandidate = null;
  const count = candidates ? candidates.length : CARD_COUNT;
  for (let i = 0; i < count; i++) {
    const card = document.createElement("div");
    card.className = "card";

    if (candidates) {
      const candidate = candidates[i];
      cardEls.set(candidate.subpromptNumber, card);
      const content = document.createElement("div");
      content.className = "card-content";
      content.textContent = candidate.text;

      const footer = document.createElement("div");
      footer.className = "card-footer";
      const rating = document.createElement("div");
      rating.className = "card-rating";
      rating.setAttribute("role", "group");
      rating.setAttribute("aria-label", "Select all that apply to this comment");
      const selected = new Set<string>();
      selectedOptions.set(candidate.subpromptNumber, selected);

      const boxes = cardOptions.map((option) => {
        const label = document.createElement("label");
        label.className = "card-option";
        const input = document.createElement("input");
        input.type = "checkbox";
        label.append(input, option);
        rating.appendChild(label);
        return { option, label, input };
      });
      for (const { option, input } of boxes) {
        input.addEventListener("change", () => {
          if (input.checked) {
            for (const other of selected) {
              if (isExclusive(option) || isExclusive(other)) selected.delete(other);
            }
            selected.add(option);
          } else {
            selected.delete(option);
          }
          for (const box of boxes) {
            box.input.checked = selected.has(box.option);
            box.label.classList.toggle("active", box.input.checked);
          }
          refreshApprove();
        });
      }

      const selectButton = document.createElement("button");
      selectButton.textContent = "Select";
      selectButton.addEventListener("click", () => previewCandidate(candidate));

      card.appendChild(content);
      footer.append(rating, selectButton);
      card.appendChild(footer);
    }

    cardsEl.appendChild(card);
  }
}

function setInputEnabled(enabled: boolean): void {
  messageBox.disabled = !enabled;
  sendButton.disabled = !enabled;
  micButton.disabled = !enabled || !SpeechRecognitionCtor;
  if (!enabled) recognition?.abort();
}

interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

const SpeechRecognitionCtor: (new () => SpeechRecognitionLike) | undefined =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
let recognition: SpeechRecognitionLike | null = null;

if (!SpeechRecognitionCtor) {
  micButton.title = "Voice dictation isn't supported in this browser. Try Chrome, Edge, or Safari.";
}

function setListening(listening: boolean): void {
  micButton.classList.toggle("listening", listening);
  micButton.setAttribute("aria-pressed", String(listening));
}

function toggleDictation(): void {
  if (!SpeechRecognitionCtor) return;
  if (recognition) {
    recognition.stop();
    return;
  }

  const rec = new SpeechRecognitionCtor();
  rec.lang = "en-US";
  rec.continuous = true;
  rec.interimResults = true;

  // Text already in the box is kept; dictation is appended after it.
  const baseText = messageBox.value;
  let finalText = "";

  rec.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) finalText += transcript;
      else interim += transcript;
    }
    const spoken = (finalText + interim).trim();
    messageBox.value = baseText && spoken ? `${baseText} ${spoken}` : baseText + spoken;
  };
  rec.onend = () => {
    recognition = null;
    setListening(false);
  };
  rec.onerror = () => {
    recognition = null;
    setListening(false);
  };

  recognition = rec;
  setListening(true);
  rec.start();
  messageBox.focus();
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
  renderTopicBanner();
  renderStartButtons();
  endChatButton.disabled = false;
  hideCommentSection();

  await fetch("/api/chat/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic }),
  });

  // The participant answers the topic first; their answer is the first turn sent to Gemini.
  messageBox.placeholder = FIRST_TURN_PLACEHOLDER;
  setInputEnabled(true);
  messageBox.focus();
}

async function generateCandidates(): Promise<void> {
  setInputEnabled(false);
  renderLoadingCards();
  const turn = turnCount + 1;

  const response = await fetch("/api/chat/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic: activeTopic, turn, conversation }),
  }).catch(() => null);

  if (!response || !response.ok) {
    renderGenerationError();
    return;
  }
  const body = await response.json();

  cardOptions = body.options as string[];
  renderCards(shuffle(body.candidates as Candidate[]));
}

// Shown in place of the cards while Gemini generates the responses.
function renderLoadingCards(): void {
  renderCards(null);
  cardsEl.setAttribute("aria-busy", "true");
  for (const card of Array.from(cardsEl.children)) {
    card.classList.add("loading");
    const spinner = document.createElement("div");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    card.appendChild(spinner);
  }
  const status = document.createElement("div");
  status.className = "visually-hidden";
  status.setAttribute("role", "status");
  status.textContent = "Generating responses...";
  cardsEl.appendChild(status);
}

function renderGenerationError(): void {
  renderCards(null);
  cardsEl.innerHTML = "";
  const notice = document.createElement("div");
  notice.className = "card";
  const text = document.createElement("div");
  text.className = "card-content";
  text.textContent = "Something went wrong generating responses.";
  const retry = document.createElement("button");
  retry.textContent = "Try again";
  retry.addEventListener("click", () => void generateCandidates());
  notice.append(text, retry);
  cardsEl.appendChild(notice);
}

async function finalizeSelection(): Promise<void> {
  const candidate = pendingCandidate;
  if (!candidate || finalizing || !allRated()) return;
  finalizing = true;

  const ratings: CandidateRating[] = currentCandidates.map((c) => ({
    subpromptNumber: c.subpromptNumber,
    // Logged in the order the options are listed, not the order they were clicked.
    options: cardOptions.filter((option) => selectedOptions.get(c.subpromptNumber)?.has(option)),
  }));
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
      ratings,
    }),
  });

  pendingCandidate = null;
  finalizing = false;
  conversation.push({ role: "assistant", text: candidate.text });
  renderMessages();

  if (turnCount >= TURN_LIMIT) {
    renderCards(null);
    await endChat("turn_limit");
    return;
  }

  renderReferenceCards(candidate.subpromptNumber);
  showCommentSection();
}

// While the participant writes their comment, the replies stay up as read-only text
// (no option boxes or Select buttons) so they can refer back to them.
function renderReferenceCards(chosenNumber: number): void {
  const shown = currentCandidates;
  renderCards(null);
  cardsEl.innerHTML = "";
  for (const candidate of shown) {
    const card = document.createElement("div");
    card.className = "card reference";
    card.classList.toggle("selected", candidate.subpromptNumber === chosenNumber);
    const content = document.createElement("div");
    content.className = "card-content";
    content.textContent = candidate.text;
    card.appendChild(content);
    cardsEl.appendChild(card);
  }
}

async function submitComment(): Promise<void> {
  const text = commentBox.value.trim();
  if (!text || activeTopic === null) return;
  recognition?.abort();

  await fetch("/api/chat/comment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participantId, scenarioNumber, topic: activeTopic, turn: turnCount, text }),
  });

  hideCommentSection();
  renderCards(null);
  setInputEnabled(true);
  messageBox.focus();
}

async function sendMessage(): Promise<void> {
  const text = messageBox.value.trim();
  if (!text || activeTopic === null) return;

  await fetch("/api/chat/message", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // A turn starts with the participant's message: message N, candidates N, selection N, comment N.
    body: JSON.stringify({ participantId, scenarioNumber, topic: activeTopic, turn: turnCount + 1, text }),
  });

  conversation.push({ role: "user", text });
  renderMessages();
  messageBox.value = "";
  messageBox.placeholder = DEFAULT_PLACEHOLDER;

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
  renderTopicBanner();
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
micButton.addEventListener("click", toggleDictation);
messageBox.addEventListener("keydown", (event) => {
  if (event.key === "Enter") sendMessage();
});

renderStartButtons();
renderCards(null);

async function loadTopicText(): Promise<void> {
  const response = await fetch("/api/topics").catch(() => null);
  if (!response || !response.ok) return;
  const { topics: all } = (await response.json()) as { topics: { id: string; text: string }[] };
  for (const topic of all) topicText.set(topic.id, topic.text);
  renderTopicBanner();
}

void loadTopicText();
