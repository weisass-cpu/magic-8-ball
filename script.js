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
  answerText.textContent = randomAnswer();
  answerText.classList.add("reveal");

  shakeButton.textContent = "Shake again";
  shakeButton.disabled = false;
}

shakeButton.addEventListener("click", shake);
