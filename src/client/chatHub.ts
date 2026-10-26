export {};
const TURN_LIMIT = 10;
const CARD_COUNT = 5;

interface Candidate {
  subpromptNumber: number;
  text: string;
}

type Vote = "up" | "down" | "none";

interface CandidateVote {
  subpromptNumber: number;
  vote: Vote;
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

const params = new URLSearchParams(window.location.search);
const participantId = params.get("participantId") ?? "";
const scenarioNumber = params.get("scenarioNumber") ?? "";
// Placeholder participant-facing topic strings, keyed by topic option.
const TOPIC_STRINGS: Record<string, string> = {
  A: "Placeholder topic string for A.",
  B: "Placeholder topic string for B.",
  C: "Placeholder topic string for C.",
  D: "Placeholder topic string for D.",
  E: "Placeholder topic string for E.",
  F: "Placeholder topic string for F.",
  G: "Placeholder topic string for G.",
  H: "Placeholder topic string for H.",
  I: "Placeholder topic string for I.",
  J: "Placeholder topic string for J.",
};

const topics = (params.get("topics") ?? "").split(",").filter(Boolean);

const startButtonsEl = document.getElementById("start-buttons") as HTMLElement;
const endChatButton = document.getElementById("end-chat") as HTMLButtonElement;
const topicBannerEl = document.getElementById("topic-banner") as HTMLElement;
const messagesEl = document.getElementById("messages") as HTMLElement;
const messageBox = document.getElementById("message-box") as HTMLInputElement;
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
const votes = new Map<number, Vote>();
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
  topicBannerEl.textContent = `Topic: ${TOPIC_STRINGS[activeTopic] ?? activeTopic}`;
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

function allVoted(): boolean {
  return currentCandidates.length > 0 && currentCandidates.every((c) => (votes.get(c.subpromptNumber) ?? "none") !== "none");
}

function refreshApprove(): void {
  if (!approveButton) return;
  const ready = allVoted();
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
  button.setAttribute("aria-label", "Confirm this message and save your thumbs");

  const tip = document.createElement("div");
  tip.className = "approve-tip";
  tip.setAttribute("role", "tooltip");
  tip.textContent = "Give every comment a thumbs up or thumbs down before confirming.";

  button.addEventListener("click", () => {
    if (!allVoted()) {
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
  votes.clear();
  cardEls.clear();
  currentCandidates = candidates ?? [];
  pendingCandidate = null;
  for (let i = 0; i < CARD_COUNT; i++) {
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
      votes.set(candidate.subpromptNumber, "none");

      const makeVoteButton = (symbol: string, label: string): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "vote-button";
        button.textContent = symbol;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", "false");
        return button;
      };
      const upButton = makeVoteButton("\u{1F44D}", "Thumbs up: I liked this comment");
      const downButton = makeVoteButton("\u{1F44E}", "Thumbs down: I did not like this comment");
      const setVote = (value: "up" | "down"): void => {
        const next: Vote = votes.get(candidate.subpromptNumber) === value ? "none" : value;
        votes.set(candidate.subpromptNumber, next);
        upButton.classList.toggle("active", next === "up");
        downButton.classList.toggle("active", next === "down");
        upButton.setAttribute("aria-pressed", String(next === "up"));
        downButton.setAttribute("aria-pressed", String(next === "down"));
        refreshApprove();
      };
      upButton.addEventListener("click", () => setVote("up"));
      downButton.addEventListener("click", () => setVote("down"));
      rating.append(upButton, downButton);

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

async function finalizeSelection(): Promise<void> {
  const candidate = pendingCandidate;
  if (!candidate || finalizing || !allVoted()) return;
  finalizing = true;

  const candidateVotes: CandidateVote[] = currentCandidates.map((c) => ({
    subpromptNumber: c.subpromptNumber,
    vote: votes.get(c.subpromptNumber) ?? "none",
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
      votes: candidateVotes,
    }),
  });

  pendingCandidate = null;
  finalizing = false;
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
  recognition?.abort();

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
