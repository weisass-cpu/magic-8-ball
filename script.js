// ---------- 1. The answers ----------
// Add, remove or change answers here. Each one goes in "quotes", followed by a comma.
const answers = [
  // Your answers
  "Why not?",
  "Won't answer",
  "Ask harder",
  "Hard NO",

  // Yes
  "Absolutely",
  "100%",
  "Obviously",
  "Signs point to yes",
  "The stars say yes",
  "Go for it",

  // No
  "Not a chance",
  "In your dreams",
  "Don't count on it",
  "Nope",
  "Big mistake",

  // Maybe
  "Maybe... maybe not",
  "Ask again later",
  "You already know",
  "Sleep on it",
  "Ask your mom",
];

// ---------- 2. Grab the parts of the page we need ----------
const ball = document.getElementById("ball");
const answerText = document.getElementById("answer");
const shakeButton = document.getElementById("shakeButton");
const questionInput = document.getElementById("questionInput");
const micButton = document.getElementById("micButton");
const helpText = document.getElementById("helpText");
const statusText = document.getElementById("statusText");
const codeButton = document.getElementById("codeButton");

// The AI server's address (our Cloudflare Worker). Empty = classic mode only.
const API_URL = "https://magic-8-ball-api.weisass.workers.dev";

// Who's asking: a random ID saved on this phone, so the server can count
// "10 per day" per phone. It isn't linked to the person in any way.
let deviceId = localStorage.getItem("deviceId");
if (!deviceId) {
  deviceId = crypto.randomUUID();
  localStorage.setItem("deviceId", deviceId);
}
let accessCode = localStorage.getItem("accessCode") || "";
let remaining = null; // AI answers left today (null = not known yet)

// Show a big "?" in the window before the first shake
answerText.classList.add("start");

// Remembers the last answer so the same one doesn't come up twice in a row
let lastFinalAnswer = null;

// ---------- 3. Helpers ----------
// Pick a random answer that is different from the one showing now
function randomAnswer() {
  let pick;
  do {
    pick = answers[Math.floor(Math.random() * answers.length)];
  } while (pick === answerText.textContent);
  return pick;
}

// Wait a number of milliseconds (1000 ms = 1 second)
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------- 4. What happens when you press the button ----------
async function shake() {
  // Already shaking? Ignore this press (or phone shake).
  if (shakeButton.disabled) return;
  stopListening();

  // Is there a question to send to the AI?
  const question = questionInput.value.replace(/\s+/g, " ").trim();
  const useAI = Boolean(API_URL && accessCode && question.length >= 3 && remaining !== 0);
  let aiResult = null;
  let aiDone = !useAI;
  if (useAI) {
    askAI(question).then((result) => {
      aiResult = result;
      aiDone = true;
    });
  }

  // Lock the button so it can't be pressed again mid-shake
  shakeButton.disabled = true;
  helpText.hidden = true;
  ball.classList.add("shaking");
  shakeButton.classList.add("shaking");
  answerText.classList.remove("start", "reveal", "long");
  answerText.classList.add("flicker");

  // Flash through answers, starting fast and slowing down (~1.5 seconds).
  // If the AI is still thinking, keep flickering slowly until it answers.
  const started = Date.now();
  let delay = 50;
  while (delay < 300 || (!aiDone && Date.now() - started < 10000)) {
    answerText.textContent = randomAnswer();
    await wait(delay);
    delay = Math.min(delay * 1.18, 300);
  }

  // Stop shaking and show the final answer. It stays until the next shake.
  ball.classList.remove("shaking");
  shakeButton.classList.remove("shaking");
  answerText.classList.remove("flicker");

  let finalAnswer;
  if (aiResult && aiResult.answer) {
    finalAnswer = aiResult.answer;
    helpText.hidden = !aiResult.help;
    questionInput.value = ""; // used up: the next shake needs a new question
  } else {
    // Classic mode, or the AI couldn't answer: pick a random answer
    // that isn't the same as last round's answer
    do {
      finalAnswer = randomAnswer();
    } while (finalAnswer === lastFinalAnswer);
    if (useAI) showAIProblem(aiDone ? aiResult : { error: "timeout" });
  }
  lastFinalAnswer = finalAnswer;
  answerText.textContent = finalAnswer;
  answerText.classList.toggle("long", finalAnswer.length > 30); // caring replies need smaller text
  answerText.classList.add("reveal");

  shakeButton.textContent = "Shake again";
  shakeButton.disabled = false;

  // Give the reader a moment before a phone shake can start a new round
  quietUntil = Date.now() + 1000;
}

// ---------- 5. Shake your phone to shake the ball ----------
// Phones have a motion sensor (accelerometer). It reports how hard the phone
// is being pushed along 3 directions: x (left/right), y (up/down), z (forward/back).
// A shake = those numbers changing a lot, very fast.

const SHAKE_STRENGTH = 15; // Higher = you have to shake harder
let lastReading = null;
let quietUntil = 0;
let motionOn = false;

function onMotion(event) {
  const a = event.accelerationIncludingGravity;
  if (!a || a.x === null) return;

  if (lastReading) {
    // How much did the phone's motion change since the last reading?
    const change =
      Math.abs(a.x - lastReading.x) +
      Math.abs(a.y - lastReading.y) +
      Math.abs(a.z - lastReading.z);

    if (change > SHAKE_STRENGTH && Date.now() > quietUntil) {
      shake();
    }
  }
  lastReading = { x: a.x, y: a.y, z: a.z };
}

// Start listening to the motion sensor
async function turnOnMotion() {
  if (motionOn || typeof DeviceMotionEvent === "undefined") return;

  // iPhones ask the user for permission first (Android doesn't need to)
  if (typeof DeviceMotionEvent.requestPermission === "function") {
    try {
      const answer = await DeviceMotionEvent.requestPermission();
      if (answer !== "granted") return;
    } catch {
      return;
    }
  }

  window.addEventListener("devicemotion", onMotion);
  motionOn = true;
}

// Android: start listening right away.
// iPhone: permission can only be asked after a tap, so we ask on the first button press.
if (typeof DeviceMotionEvent !== "undefined" &&
    typeof DeviceMotionEvent.requestPermission !== "function") {
  turnOnMotion();
}

// On phones and tablets, tell people they can shake
if (typeof DeviceMotionEvent !== "undefined" && navigator.maxTouchPoints > 0) {
  document.querySelector(".hint").textContent =
    "Think of a yes-or-no question, then tap Shake or shake your phone.";
}

// ---------- 6. Connect the button ----------
shakeButton.addEventListener("click", () => {
  turnOnMotion(); // On iPhone, the first tap asks for motion permission
  shake();
});

// ---------- 7. Add to Home Screen ----------
const installButton = document.getElementById("installButton");
const installSteps = document.getElementById("installSteps");
const installStepsList = document.getElementById("installStepsList");

// Lets the app open offline once it's on the home screen
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js");
}

// Already opened from the home screen? Then there's nothing to add.
const alreadyInstalled =
  window.matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;

const isPhone = navigator.maxTouchPoints > 0;
const isIPhone =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPads say "Mac"

let installPrompt = null; // Android/Chrome gives us a one-tap install

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault(); // Don't show the browser's own banner; we have a button
  installPrompt = event;
  if (!alreadyInstalled) installButton.hidden = false;
});

// Show the button on phones even before (or without) the one-tap option
if (isPhone && !alreadyInstalled) {
  installButton.hidden = false;
}

function showSteps(steps) {
  installStepsList.innerHTML = steps.map((step) => `<li>${step}</li>`).join("");
  installSteps.showModal();
}

installButton.addEventListener("click", async () => {
  if (installPrompt) {
    // Android/Chrome: show the real "Install app" popup
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    if (outcome === "accepted") installButton.hidden = true;
  } else if (isIPhone) {
    showSteps([
      "Tap the <strong>Share</strong> button (square with an arrow).",
      "Scroll down and tap <strong>Add to Home Screen</strong>.",
      "Tap <strong>Add</strong>.",
    ]);
  } else {
    showSteps([
      "Tap your browser's <strong>menu</strong> (⋮ or ☰).",
      "Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.",
      "Tap <strong>Add</strong> or <strong>Install</strong>.",
    ]);
  }
});

document.getElementById("closeSteps").addEventListener("click", () => {
  installSteps.close();
});

// Once it's installed, hide the button
window.addEventListener("appinstalled", () => {
  installButton.hidden = true;
});

// ---------- 8. Talking to the AI server ----------
async function callServer(path, data) {
  try {
    const response = await fetch(API_URL + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: accessCode, deviceId, ...data }),
    });
    return await response.json();
  } catch {
    return { error: "offline" };
  }
}

async function askAI(question) {
  const result = await callServer("/ask", { question });
  if (typeof result.remaining === "number") remaining = result.remaining;
  if (result.answer) updateStatus();
  return result;
}

function updateStatus() {
  if (!API_URL) {
    statusText.textContent = "";
    codeButton.hidden = true;
  } else if (!accessCode) {
    statusText.textContent = "Classic mode: random answers.";
    codeButton.textContent = "Have an access code?";
  } else if (remaining === 0) {
    statusText.textContent = "No AI answers left today. Classic answers until tomorrow.";
    codeButton.textContent = "Change access code";
  } else if (typeof remaining === "number") {
    statusText.textContent =
      remaining === 1 ? "1 AI answer left today" : `${remaining} AI answers left today`;
    codeButton.textContent = "Change access code";
  } else {
    statusText.textContent = "";
    codeButton.textContent = "Change access code";
  }
}

// Explain why we fell back to a random answer
function showAIProblem(result) {
  const error = result && result.error;
  if (error === "limit") {
    remaining = 0;
    updateStatus();
  } else if (error === "bad_code") {
    forgetCode();
    statusText.textContent = "Your access code stopped working. Classic answers for now.";
  } else if (error === "bad_question") {
    statusText.textContent = "That question was too short or too long. Here's a classic answer.";
  } else {
    statusText.textContent = "The spirits are offline. Here's a classic answer.";
  }
}

function forgetCode() {
  accessCode = "";
  remaining = null;
  localStorage.removeItem("accessCode");
  updateStatus();
}

// ---------- 9. Access code popup ----------
const codeDialog = document.getElementById("codeDialog");
const codeForm = document.getElementById("codeForm");
const codeInput = document.getElementById("codeInput");
const codeError = document.getElementById("codeError");
const saveCode = document.getElementById("saveCode");

codeButton.addEventListener("click", () => {
  codeInput.value = "";
  codeError.hidden = true;
  codeDialog.showModal();
});

document.getElementById("cancelCode").addEventListener("click", () => codeDialog.close());

codeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const tryCode = codeInput.value.trim();
  if (!tryCode) return;

  // Check the code with the server before saving it (this costs no AI tokens)
  saveCode.disabled = true;
  const previous = accessCode;
  accessCode = tryCode;
  const result = await callServer("/status", {});
  saveCode.disabled = false;

  if (typeof result.remaining === "number") {
    localStorage.setItem("accessCode", tryCode);
    remaining = result.remaining;
    updateStatus();
    codeDialog.close();
  } else {
    accessCode = previous;
    codeError.textContent =
      result.error === "bad_code" ? "That code didn't work."
      : result.error === "too_many_tries" ? "Too many tries. Try again tomorrow."
      : "Couldn't reach the server. Check your connection.";
    codeError.hidden = false;
  }
});

// On load: if we have a code, find out how many answers are left
updateStatus();
if (API_URL && accessCode) {
  callServer("/status", {}).then((result) => {
    if (typeof result.remaining === "number") remaining = result.remaining;
    else if (result.error === "bad_code") forgetCode();
    updateStatus();
  });
}

// ---------- 10. Say your question (speech to text) ----------
// Uses the phone's own speech recognition: free, and no AI tokens are used.
// Works in Chrome (Android) and Safari (iPhone). Elsewhere, just type.
const SpeechRecognizer = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;

function stopListening() {
  if (recognizer) recognizer.stop();
}

if (SpeechRecognizer) {
  micButton.hidden = false;

  micButton.addEventListener("click", () => {
    if (recognizer) {
      stopListening();
      return;
    }

    recognizer = new SpeechRecognizer();
    recognizer.lang = navigator.language || "en-US";
    recognizer.interimResults = true; // show words as you speak
    recognizer.continuous = false; // stop when you stop talking

    recognizer.onresult = (event) => {
      const words = Array.from(event.results).map((r) => r[0].transcript).join("");
      questionInput.value = words.slice(0, 150);
    };

    recognizer.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        statusText.textContent = "Microphone blocked. Allow it in your browser settings, or type.";
      } else if (event.error === "no-speech") {
        statusText.textContent = "Didn't catch that. Tap the mic and try again.";
      } else {
        statusText.textContent = "Voice input isn't working here. Type your question instead.";
      }
    };

    recognizer.onend = () => {
      recognizer = null;
      micButton.classList.remove("listening");
      micButton.setAttribute("aria-label", "Say your question");
    };

    questionInput.value = "";
    micButton.classList.add("listening");
    micButton.setAttribute("aria-label", "Stop listening");
    updateStatus();
    recognizer.start();
  });
}

// Pressing Enter/Go in the question box shakes the ball
questionInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    questionInput.blur(); // hide the phone keyboard
    shake();
  }
});
