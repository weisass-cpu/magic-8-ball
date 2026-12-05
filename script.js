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

// Show the big "8" before the first shake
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

  // Lock the button so it can't be pressed again mid-shake
  shakeButton.disabled = true;
  ball.classList.add("shaking");
  shakeButton.classList.add("shaking");
  answerText.classList.remove("start", "reveal");
  answerText.classList.add("flicker");

  // Flash through answers, starting fast and slowing down (~1.8 seconds)
  let delay = 50;
  while (delay < 300) {
    answerText.textContent = randomAnswer();
    await wait(delay);
    delay = delay * 1.18;
  }

  // Stop shaking and show the final answer. It stays until the next shake.
  ball.classList.remove("shaking");
  shakeButton.classList.remove("shaking");
  answerText.classList.remove("flicker");
  // Pick a final answer that isn't the same as last round's answer
  let finalAnswer;
  do {
    finalAnswer = randomAnswer();
  } while (finalAnswer === lastFinalAnswer);
  lastFinalAnswer = finalAnswer;
  answerText.textContent = finalAnswer;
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
