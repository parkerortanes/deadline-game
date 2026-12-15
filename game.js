// Deadline: a 5-round daily game (Bullseye, Guess, Bullseye, Guess, Bullseye),
// each round from a different category, then an end screen. The rounds are
// picked from the date, so everyone gets the same set each day.

const ROUND_TYPES = ["bullseye", "guess", "bullseye", "guess", "bullseye"];

// ---- Which day, and a random-number maker seeded from it ----

// "2026-11-01" for the given date, using the player's local time.
function dateKey(date) {
  const pad = function (n) { return String(n).padStart(2, "0"); };
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

// Today's local date, or the ?date=YYYY-MM-DD testing helper if it's a real date.
function puzzleDate() {
  const param = new URLSearchParams(location.search).get("date");
  if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) {
    const [y, m, d] = param.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    if (dateKey(date) === param) return date; // rejects things like 2026-02-31
  }
  return new Date();
}

// Turns text into a whole number (FNV-1a hash), used as the seed.
function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Seeded random (mulberry32): same seed -> same numbers, on every computer.
// Works like Math.random(): returns a number from 0 up to (not including) 1.
function makeRandom(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// rng = a random-number maker from makeRandom().
function randomFrom(list, rng) {
  return list[Math.floor(rng() * list.length)];
}

// Returns a shuffled copy of the list (Fisher-Yates shuffle).
function shuffled(list, rng) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// 100 for exact, minus 3 per year under (never below 0), 0 if over.
function scoreGuess(guess, answer) {
  if (guess > answer) return 0;
  const yearsUnder = answer - guess;
  return Math.max(0, 100 - 3 * yearsUnder);
}

function labelFor(guess, answer) {
  if (guess > answer) return "Bust";
  const yearsUnder = answer - guess;
  if (yearsUnder === 0) return "Bullseye";
  if (yearsUnder <= 5) return "Close";
  if (yearsUnder <= 15) return "Under";
  return "Way under";
}

// "Way under" -> "label-way-under" (the color for that result, in style.css).
function labelClass(label) {
  return "label-" + label.toLowerCase().replace(" ", "-");
}

// ---- Twist rules (round 3 and 5) ----

// The part of a name the twist looks at: a song's title only ("Hey Jude" by The Beatles -> hey jude).
function twistName(item) {
  const title = item.name.match(/^"([^"]+)"/);
  return simplify(title ? title[1] : item.name);
}

// text = short form (end screen), phrase = end of the prompt sentence, must = "doesn't fit" message.
const TWISTS = [
  { text: "starts with A–M", phrase: "that starts with A–M", must: "start with A–M",
    test: function (i) { return /^[a-m]/.test(twistName(i)); } },
  { text: "starts with N–Z", phrase: "that starts with N–Z", must: "start with N–Z",
    test: function (i) { return /^[n-z]/.test(twistName(i)); } },
  { text: "one-word name", phrase: "with a one-word name", must: "have a one-word name",
    test: function (i) { return !twistName(i).includes(" "); } },
  { text: "two or more words", phrase: "with a name of two or more words", must: "have two or more words",
    test: function (i) { return twistName(i).includes(" "); } },
];

// Items that count this round: on the twist (if any) and not past the target.
function validItems(round) {
  return round.category.items.filter(function (i) {
    return i.year <= round.target && (!round.twist || round.twist.test(i));
  });
}

function anchorYear(anchor) {
  return Number(anchor.date.slice(0, 4));
}

// "1904-10-27" -> "Oct 27, 1904"
function anchorDateText(anchor) {
  const [y, m, d] = anchor.date.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setFullYear(y); // new Date() treats years under 100 as 19xx
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// ---- Bullseye name matching ----

// Lowercase, drop punctuation, squash spaces: "  Rubik's  cube" -> "rubiks cube".
function simplify(text) {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

// Number of single-letter changes (add, remove, swap) to turn a into b.
function editDistance(a, b) {
  let prev = [];
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = row;
  }
  return prev[b.length];
}

// Exact match (ignoring case, spaces, punctuation), or null.
function findExact(items, typed) {
  const t = simplify(typed);
  return items.find(function (i) { return simplify(i.name) === t; }) || null;
}

// Best "Did you mean" item, or null. Compares what was typed against every
// run of the same number of words inside each name, so "berlin wal" finds
// "Fall of the Berlin Wall". Allows about 1 typo per 4 letters.
function findClosest(items, typed) {
  const t = simplify(typed);
  if (t.length < 4) return null;
  const allowed = Math.max(1, Math.floor(t.length / 4));
  const typedWordCount = t.split(" ").length;

  let best = null;
  let bestDistance = Infinity;
  for (const item of items) {
    const words = simplify(item.name).split(" ");
    const size = Math.min(typedWordCount, words.length);
    for (let start = 0; start + size <= words.length; start++) {
      const piece = words.slice(start, start + size).join(" ");
      const distance = editDistance(t, piece);
      const better = distance < bestDistance ||
        (distance === bestDistance && item.name.length < best.name.length);
      if (distance <= allowed && better) {
        best = item;
        bestDistance = distance;
      }
    }
  }
  return best;
}

// ---- Page elements ----

const messageEl = document.getElementById("message");
const resultEl = document.getElementById("result");
const nextButton = document.getElementById("next");

const guessSection = document.getElementById("guess-round");
const guessForm = document.getElementById("guess-form");
const guessInput = document.getElementById("guess");
const guessButton = document.getElementById("guess-submit");

const bullseyeSection = document.getElementById("bullseye-round");
const bullseyeForm = document.getElementById("bullseye-form");
const pickInput = document.getElementById("pick");
const bullseyeButton = document.getElementById("bullseye-submit");
const dymEl = document.getElementById("did-you-mean");
const hintButton = document.getElementById("hint");
const hintNamesEl = document.getElementById("hint-names");
const bullseyePromptEl = document.getElementById("bullseye-prompt");
const twistPromptEl = document.getElementById("twist-prompt");
const decisionEl = document.getElementById("pick-decision");
const stickButton = document.getElementById("stick");

const endSection = document.getElementById("end");

// ---- Game state ----

// Day 0 of the Guess playlist = launch date = Deadline No. 1 (Monday 2026-11-23).
const FIRST_DAY = "2026-11-23";

// Whole days from FIRST_DAY to date (negative if before it).
function dayNumber(date) {
  const [y, m, d] = FIRST_DAY.split("-").map(Number);
  const ms = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(y, m - 1, d);
  return Math.round(ms / 86400000);
}

// Every item from every category, shuffled once in a fixed order (same for
// everyone, every day). Each day takes the next 2 as its Guess questions, so
// nothing repeats until the list runs out. Pairs are fixed up so each day's
// 2 questions come from different categories.
function buildGuessPlaylist() {
  const pool = [];
  for (const category of Object.values(DATA)) {
    for (const item of category.items) pool.push({ category: category, item: item });
  }
  const list = shuffled(pool, makeRandom(hashText("deadline guess playlist")));
  for (let i = 0; i + 1 < list.length; i += 2) {
    if (list[i].category === list[i + 1].category) {
      const j = list.findIndex(function (e, k) {
        return k > i + 1 && e.category !== list[i].category;
      });
      if (j !== -1) [list[i + 1], list[j]] = [list[j], list[i + 1]];
    }
  }
  return list;
}

const guessPlaylist = buildGuessPlaylist();

// All 5 rounds for a date: 5 different categories, in B G B G B order.
// practice = true: a fresh random set instead (date is ignored).
function planRounds(date, practice) {
  const seed = practice ? Math.floor(Math.random() * 4294967296) : hashText(dateKey(date));
  const rng = makeRandom(seed);

  let guesses;
  if (practice) {
    // 2 random Guess questions from different categories (doesn't use up the daily playlist).
    const pool = shuffled(guessPlaylist, rng);
    guesses = [pool[0], pool.find(function (e) { return e.category !== pool[0].category; })];
  } else {
    // Today's 2 Guess questions: the next pair in the playlist (starts over when it runs out).
    const pairCount = Math.floor(guessPlaylist.length / 2);
    const pair = ((dayNumber(date) % pairCount) + pairCount) % pairCount;
    guesses = [guessPlaylist[2 * pair], guessPlaylist[2 * pair + 1]];
  }

  // Bullseye rounds: 3 of the categories the Guess questions didn't use.
  const bullseyeCategories = shuffled(
    Object.values(DATA).filter(function (c) {
      return c !== guesses[0].category && c !== guesses[1].category;
    }),
    rng
  );

  // Last round uses today's "on this day" anchor (not in practice). Save for it a
  // category that has something from that year or earlier.
  const monthDay = dateKey(date).slice(5);
  const todaysAnchor = practice ? null : ANCHORS.find(function (a) { return a.date.slice(5) === monthDay; });
  if (todaysAnchor) {
    const fits = bullseyeCategories.findIndex(function (c) {
      return c.items.some(function (i) { return i.year <= anchorYear(todaysAnchor); });
    });
    if (fits !== -1) bullseyeCategories.push(bullseyeCategories.splice(fits, 1)[0]);
  }

  // The 3 Bullseye rounds get harder: plain, then + twist (x1.5 points), then anchor + twist (x2 points).
  let bullseyeCount = 0;
  return ROUND_TYPES.map(function (type) {
    if (type === "guess") {
      const g = guesses.shift();
      return { type: type, category: g.category, item: g.item, multiplier: 1 };
    }
    const category = bullseyeCategories.shift();
    bullseyeCount++;
    if (bullseyeCount === 2) return Object.assign(planTwistRound(category, rng), { multiplier: 1.5 });
    if (bullseyeCount === 3) return Object.assign(planDeadlineRound(category, todaysAnchor, rng), { multiplier: 2 });
    // Target = a real item's year, so at least one bullseye is always possible.
    return { type: type, category: category, target: randomFrom(category.items, rng).year, multiplier: 1 };
  });
}

// Most points possible for the whole set: 100 per round times its multiplier (650).
function maxTotal() {
  return rounds.reduce(function (sum, r) { return sum + 100 * r.multiplier; }, 0);
}

// Plain target + a twist. Target = year of an item that fits the twist.
function planTwistRound(category, rng) {
  const twists = TWISTS.filter(function (t) { return category.items.some(t.test); });
  const twist = randomFrom(twists, rng);
  const target = randomFrom(category.items.filter(twist.test), rng).year;
  return { type: "bullseye", category: category, target: target, twist: twist };
}

// Deadline = an anchor event (year hidden) + a twist, if one has an answer in time.
// No usable anchor for today -> a random one that works, without "on this day".
function planDeadlineRound(category, todaysAnchor, rng) {
  const inTime = function (a) {
    return category.items.filter(function (i) { return i.year <= anchorYear(a); });
  };
  let anchor = todaysAnchor;
  if (!anchor || inTime(anchor).length === 0) {
    anchor = randomFrom(ANCHORS.filter(function (a) { return inTime(a).length > 0; }), rng);
  }
  const twists = TWISTS.filter(function (t) { return inTime(anchor).some(t.test); });
  return {
    type: "bullseye",
    category: category,
    target: anchorYear(anchor),
    anchor: anchor,
    onThisDay: anchor === todaysAnchor,
    twist: twists.length > 0 ? randomFrom(twists, rng) : null,
  };
}

// index.html?practice = practice mode (random set; won't count toward stats).
const isPractice = new URLSearchParams(location.search).has("practice");
const today = puzzleDate();
const rounds = planRounds(today, isPractice);

let roundIndex = 0;
let suggestion = null; // current "Did you mean" item
let hintNames = null;  // Revealed names, or null before using Hint
let firstPick = null;
let twisted = false;
const results = [];    // one entry per finished round, for the end screen

// True once the current round has its one answer.
function roundAnswered() {
  return results.length > roundIndex;
}

// ---- Showing rounds ----

// HUD bar: "ROUND 3/5", one square per round (colored by its result), running score.
function updateHud() {
  const total = results.reduce(function (sum, r) { return sum + r.score; }, 0);
  document.getElementById("hud-round").textContent = roundIndex < rounds.length
    ? "ROUND " + (roundIndex + 1) + "/" + rounds.length
    : "FINAL";
  document.getElementById("hud-boxes").innerHTML = rounds.map(function (r, i) {
    return '<span class="box ' + (results[i] ? labelClass(results[i].label) : "") + '"></span>';
  }).join("");
  document.getElementById("hud-score").textContent = "SCORE " + total;
}

function showRound(pending) {
  const round = rounds[roundIndex];
  updateHud();
  resetScene();
  messageEl.textContent = "";
  resultEl.innerHTML = "";
  resultEl.hidden = false;
  nextButton.hidden = true;
  dymEl.hidden = true;
  suggestion = null;
  setHintNames();
  firstPick = null;
  twisted = false;
  decisionEl.hidden = true;
  twistPromptEl.hidden = true;
  bullseyePromptEl.classList.remove("muted");

  guessSection.hidden = round.type !== "guess";
  bullseyeSection.hidden = round.type !== "bullseye";

  if (round.type === "guess") {
    document.getElementById("question").textContent =
      round.category.question.replace("{name}", round.item.name);
    resetInput(guessInput, guessButton);
  } else {
    bullseyePromptEl.textContent = bullseyePrompt(round);
    const badge = document.getElementById("multiplier");
    badge.textContent = "×" + round.multiplier + " points";
    badge.hidden = round.multiplier === 1;
    if (pending && pending.round === roundIndex) {
      setHintNames(pending.hintNames);
      firstPick = round.category.items.find(function (item) {
        return item.name === pending.first && (!round.twist || round.twist.test(item));
      }) || null;
    }
    if (!firstPick) resetInput(pickInput, bullseyeButton);
    else if (pending.twisted) showTwistAnswer();
    else showPickDecision();
  }
}

// One sentence, e.g. "Name an invention invented in 1875 or earlier that starts with A–M."
function bullseyePrompt(round) {
  const start = "Name " + round.category.pick;
  if (round.anchor) {
    return start + " in or before the year " + round.anchor.name +
      (round.onThisDay ? " (on this day in history)" : "") +
      (round.twist ? ", " + round.twist.phrase : "") + ".";
  }
  return start + " in " + round.target + " or earlier" + (round.twist ? " " + round.twist.phrase : "") + ".";
}

function resetInput(input, button) {
  input.value = "";
  input.disabled = false;
  button.disabled = false;
  input.focus();
}

// Called once per round with the answer; locks the round and shows Next.
// years = { answer, target }, for the timeline animation.
function finishRound(result, html, years) {
  if (roundAnswered()) return; // ignore a second answer
  results.push(result);
  saveProgress();
  messageEl.textContent = "";
  dymEl.hidden = true;
  decisionEl.hidden = true;
  // The question steps aside for the archery scene (a small copy stays on the card);
  // showRound brings it back.
  const asked = document.getElementById(rounds[roundIndex].type === "guess" ? "question" : "bullseye-prompt").textContent;
  guessSection.hidden = true;
  bullseyeSection.hidden = true;
  const askedEl = document.createElement("p");
  askedEl.className = "asked";
  askedEl.textContent = asked;
  resultEl.innerHTML =
    askedEl.outerHTML +
    '<p class="score-pop"><span class="pop-label ' + labelClass(result.label) + '" hidden>' +
    result.label + '</span><span class="pop-points">+0</span>' +
    (result.multiplier > 1 ? '<span class="pop-mult">×' + result.multiplier + "</span>" : "") +
    "</p>" + html;
  resultEl.hidden = true; // the shot gets the whole screen; the card slides in after

  // One answer per round: lock both boxes and buttons.
  guessInput.disabled = true;
  guessButton.disabled = true;
  pickInput.disabled = true;
  bullseyeButton.disabled = true;
  hintButton.disabled = true;

  // Clock guy shoots; then the card slides in, the label stamps in and the score counts up.
  const thisRound = roundIndex;
  playArchery(years.answer, years.target, function () {
    if (roundIndex !== thisRound) return; // player already moved on
    resultEl.hidden = false;
    resultEl.classList.remove("slide-in");
    void resultEl.offsetWidth; // restart the slide-in animation
    resultEl.classList.add("slide-in");
    resultEl.querySelector(".pop-label").hidden = false;
    tickScore(resultEl.querySelector(".pop-points"), result.score, function () { playSound("blip"); });
    if (result.label === "Bullseye") { confetti(resultEl); playSound("ding"); }
    if (result.label === "Bust") { shake(); playSound("boom"); }
    updateHud();

    const isLast = roundIndex === rounds.length - 1;
    nextButton.textContent = isLast ? "See results" : "Next round";
    nextButton.hidden = false;
    nextButton.focus(); // so Enter presses it
  });
}

// During the shot, a tap anywhere or Enter skips to where the arrow lands.
// (These fire before the Submit that starts a shot, so they never skip it by accident.)
document.addEventListener("pointerdown", skipArchery);
document.addEventListener("keydown", function (event) {
  if (event.key === "Enter" && scene.busy) {
    event.preventDefault();
    skipArchery();
  }
});

nextButton.addEventListener("click", function () {
  roundIndex++;
  if (roundIndex < rounds.length) {
    showRound();
  } else {
    showEnd();
  }
});

// ---- Guess round: "When was the zipper invented?" ----

guessForm.addEventListener("submit", function (event) {
  event.preventDefault(); // stop the page from reloading
  const round = rounds[roundIndex];

  const text = guessInput.value.trim();
  if (!/^-?\d+$/.test(text)) {
    messageEl.textContent = "Enter a year";
    return;
  }

  const guess = Number(text);
  const answer = round.item.year;
  const score = scoreGuess(guess, answer) * round.multiplier;
  const label = labelFor(guess, answer);

  finishRound(
    {
      score: score,
      label: label,
      multiplier: round.multiplier,
      line: "Guess · " + round.item.name + " · you " + guess + ", answer " + answer +
        " · " + label + " · " + score,
    },
    "<p>Your guess: " + guess + "</p>" +
    "<p>Answer: " + answer + "</p>" +
    (round.item.note ? "<p>Note: " + round.item.note + "</p>" : ""),
    { answer: guess, target: answer }
  );
});

// ---- Bullseye round: "Inventions — target 1903" ----

bullseyeForm.addEventListener("submit", function (event) {
  event.preventDefault();
  if (roundAnswered() || !decisionEl.hidden) return;
  const items = rounds[roundIndex].category.items;

  // Enter while "Did you mean" is showing = Yes.
  if (!dymEl.hidden && suggestion) {
    tryPick(suggestion);
    return;
  }

  const exact = findExact(items, pickInput.value);
  if (exact) {
    tryPick(exact);
    return;
  }
  suggestion = findClosest(items, pickInput.value);
  if (suggestion) {
    messageEl.textContent = "";
    document.getElementById("dym-text").textContent =
      "Did you mean " + suggestion.name + "?";
    dymEl.hidden = false;
  } else {
    dymEl.hidden = true;
    messageEl.textContent = "Not on the list. Try again.";
  }
});

document.getElementById("dym-yes").addEventListener("click", function () {
  tryPick(suggestion);
});

document.getElementById("dym-no").addEventListener("click", function () {
  dymEl.hidden = true;
  messageEl.textContent = "Try again.";
  pickInput.focus();
});

// Typing again clears an old "Did you mean".
pickInput.addEventListener("input", function () {
  dymEl.hidden = true;
});

// Hint: 3 names, years hidden. 2 that count + 1 on the twist but too late (if one exists), shuffled.
function hintItems(round) {
  const valid = shuffled(validItems(round), Math.random);
  const late = shuffled(round.category.items.filter(function (i) {
    return i.year > round.target && (!round.twist || round.twist.test(i));
  }), Math.random);
  const picks = valid.slice(0, late.length > 0 ? 2 : 3).concat(late.slice(0, 1));
  return shuffled(picks, Math.random);
}

function setHintNames(names = null) {
  hintNames = names;
  hintButton.disabled = Boolean(hintNames);
  hintNamesEl.textContent = hintNames ? "Maybe: " + hintNames.join(" · ") : "";
}

hintButton.addEventListener("click", function () {
  if (hintNames || firstPick || roundAnswered()) return;
  setHintNames(hintItems(rounds[roundIndex]).map(function (i) {
    return i.name;
  }));
  saveProgress(true);
  pickInput.focus();
});

// A name off the twist doesn't count as the answer: say so and let them try again.
function tryPick(item) {
  if (!item || roundAnswered() || !decisionEl.hidden) return;
  dymEl.hidden = true;
  if (item === firstPick) {
    messageEl.textContent = "That's your first pick. Name a different one.";
    pickInput.focus();
    return;
  }
  const twist = rounds[roundIndex].twist;
  if (twist && !twist.test(item)) {
    messageEl.textContent = item.name + " doesn't fit: it has to " + twist.must + ". Try again.";
    pickInput.focus();
    return;
  }
  if (twisted) {
    finishBullseye(item);
    return;
  }
  firstPick = item;
  saveProgress(true);
  showPickDecision();
}

function showPickDecision() {
  const round = rounds[roundIndex];
  messageEl.textContent = "";
  bullseyeSection.hidden = true;
  hintButton.disabled = true;
  document.getElementById("decision-target").textContent =
    "ROUND " + (roundIndex + 1) + " · TARGET " + (round.anchor ? "HIDDEN" : round.target);
  document.getElementById("decision-pick").textContent = firstPick.name + " (" + firstPick.year + ")";
  document.getElementById("decision-points").textContent = round.anchor ? "???" : bullseyeScore(firstPick, round);
  document.getElementById("decision-unit").textContent = round.anchor ? "points hidden" : "points at stake";
  decisionEl.hidden = false;
  stickButton.focus();
}

function showTwistAnswer() {
  twisted = true;
  decisionEl.hidden = true;
  bullseyeSection.hidden = false;
  bullseyePromptEl.classList.add("muted");
  twistPromptEl.hidden = false;
  hintButton.disabled = true;
  resetInput(pickInput, bullseyeButton);
}

stickButton.addEventListener("click", function () {
  if (!decisionEl.hidden) finishBullseye(firstPick);
});

document.getElementById("twist").addEventListener("click", function () {
  if (decisionEl.hidden) return;
  showTwistAnswer();
  saveProgress(true);
});

// Hint's -10 comes off first, then the round's multiplier.
function bullseyeScore(item, round) {
  return Math.round(Math.max(0, scoreGuess(item.year, round.target) - (hintNames ? 10 : 0)) * round.multiplier);
}

function finishBullseye(item) {
  const round = rounds[roundIndex];
  const target = round.target;
  const score = bullseyeScore(item, round);
  const label = labelFor(item.year, target);

  // Best possible answers: exact hits, or the latest ones in time if nothing hits exactly.
  const valid = validItems(round);
  const bestYear = Math.max.apply(null, valid.map(function (i) { return i.year; }));
  const best = valid
    .filter(function (i) { return i.year === bestYear; })
    .map(function (i) { return i.name; });
  const bestLine = bestYear === target
    ? "Exact hits for " + target + ": " + best.join(", ")
    : "Best possible: " + best.join(", ") + " (" + bestYear + ")";

  // "You beat 80% of possible answers": every other name that fits the twist (busts included),
  // compared by score before any hint penalty.
  const others = round.category.items.filter(function (i) {
    return i !== item && (!round.twist || round.twist.test(i));
  });
  const myRaw = scoreGuess(item.year, target);
  const beaten = others.filter(function (i) { return scoreGuess(i.year, target) < myRaw; }).length;
  const beatLine = others.length > 0
    ? "You beat " + Math.round(100 * beaten / others.length) + "% of possible answers"
    : "";

  const anchorText = round.anchor
    ? round.anchor.name.charAt(0).toUpperCase() + round.anchor.name.slice(1) +
      " on " + anchorDateText(round.anchor) + "."
    : "";
  const deadline = round.anchor ? "before " + round.anchor.name + " (" + target + ")" : "target " + target;

  finishRound(
    {
      score: score,
      label: label,
      multiplier: round.multiplier,
      line: "Bullseye · " + round.category.title + " · " + deadline +
        (round.twist ? " · twist: " + round.twist.text : "") + " · " +
        item.name + " (" + item.year + ") · " + label + " · " + score +
        (round.multiplier > 1 ? " (×" + round.multiplier + ")" : "") + (hintNames ? " (hint)" : "") +
        (twisted ? " (twisted)" : ""),
      twisted: twisted,
    },
    (round.anchor ? '<p class="anchor-reveal">' + anchorText + "</p>" : "") +
    "<p>Your pick: " + item.name + " (" + item.year + ")</p>" +
    (twisted ? "<p>Twisted: first pick " + firstPick.name + " (" + firstPick.year + ")</p>" : "") +
    (hintNames ? "<p>Hint used (-10)</p>" : "") +
    (item.note ? "<p>Note: " + item.note + "</p>" : "") +
    (beatLine ? '<p class="beat">' + beatLine + "</p>" : "") +
    "<p>" + bestLine + "</p>",
    { answer: item.year, target: target }
  );
}

// ---- End screen ----

function showEnd() {
  guessSection.hidden = true;
  bullseyeSection.hidden = true;
  nextButton.hidden = true;
  messageEl.textContent = "";
  resultEl.innerHTML = "";
  updateHud();

  const total = results.reduce(function (sum, r) { return sum + r.score; }, 0);
  const max = maxTotal();
  document.getElementById("total").textContent = "Total: " + total + " / " + max;
  startMascot(document.getElementById("end-mascot"), total >= max * 0.7 ? "dance" : total < max * 0.3 ? "slump" : "idle");

  const list = document.getElementById("breakdown");
  for (const r of results) {
    const li = document.createElement("li");
    li.textContent = r.line;
    list.appendChild(li);
  }

  // Share line for the daily game only (practice has no puzzle number).
  if (!isPractice) {
    document.getElementById("share-line").textContent = shareLine(total);
    recordFinish(total);
    document.getElementById("stats").textContent =
      "Played " + saved.played + " · Best " + saved.best + " · Streak " + saved.streak;
    document.getElementById("share").hidden = false;
    startCountdown();
  }
  endSection.hidden = false;
}

// ---- Share line ----

const LABEL_EMOJI = {
  "Bullseye": "🎯",
  "Close": "🟩",
  "Under": "🟨",
  "Way under": "⬜",
  "Bust": "💥",
};

// "Deadline No. 1  512/650 🎯🟩💥🟨🟩" (No. 1 = FIRST_DAY).
function shareLine(total) {
  const emojis = results.map(function (r) { return LABEL_EMOJI[r.label] + (r.twisted ? "🔁" : ""); }).join("");
  return "Deadline No. " + (dayNumber(today) + 1) + "  " + total + "/" + maxTotal() + " " + emojis;
}

const copyButton = document.getElementById("copy");
copyButton.addEventListener("click", function () {
  const text = document.getElementById("share-line").textContent;
  copyText(text).then(function () {
    copyButton.textContent = "Copied!";
    setTimeout(function () { copyButton.textContent = "Copy"; }, 2000);
  });
});

// Copies text to the clipboard. Uses the modern way if the browser allows it,
// otherwise the older select-and-copy way (needed on some file:// pages).
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).catch(function () { oldCopy(text); });
  }
  oldCopy(text);
  return Promise.resolve();
}

function oldCopy(text) {
  const box = document.createElement("textarea");
  box.value = text;
  document.body.appendChild(box);
  box.select();
  document.execCommand("copy");
  box.remove();
}

// ---- Countdown to next puzzle ----

const countdownEl = document.getElementById("countdown");

// Updates "Next puzzle in hh:mm:ss" every second until the player's local midnight,
// then shows a link to the new puzzle.
function startCountdown() {
  const pad = function (n) { return String(n).padStart(2, "0"); };
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  let timer = null;
  function tick() {
    const secondsLeft = Math.floor((midnight - new Date()) / 1000);
    if (secondsLeft <= 0) {
      clearInterval(timer);
      countdownEl.innerHTML = 'New puzzle ready! <a href="index.html">Play it</a>';
      return;
    }
    const h = Math.floor(secondsLeft / 3600);
    const m = Math.floor((secondsLeft % 3600) / 60);
    const s = secondsLeft % 60;
    countdownEl.textContent = "Next puzzle in " + pad(h) + ":" + pad(m) + ":" + pad(s);
  }
  timer = setInterval(tick, 1000);
  tick();
}

// ---- Saved stats and progress (daily game only, kept in this browser) ----

// Everything lives under one localStorage key:
// { played, best, streak, lastDone: "2026-10-27", progress: { date, results, pending } }
const STORAGE_KEY = "deadline";

function loadSaved() {
  const empty = { played: 0, best: 0, streak: 0, lastDone: null, progress: null };
  try {
    return Object.assign(empty, JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch (e) {
    return empty; // storage blocked or broken: start fresh
  }
}

function writeSaved() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch (e) {
    // Storage blocked (e.g. private window): the game still works, it just won't remember.
  }
}

const saved = loadSaved();

// Saves today's finished rounds and, while a round is in play, its hint and first pick.
function saveProgress(keepPending) {
  if (isPractice) return;
  saved.progress = { date: dateKey(today), results: results };
  if (keepPending) {
    saved.progress.pending = {
      round: roundIndex,
      first: firstPick ? firstPick.name : null,
      twisted: twisted,
      hintNames: hintNames
    };
  }
  writeSaved();
}

// Counts a finished daily game once. Streak goes up if the last finished game was the day before.
function recordFinish(total) {
  if (saved.lastDone === dateKey(today)) return; // already counted (reloaded end screen)
  const [y, m, d] = (saved.lastDone || "").split("-").map(Number);
  const playedYesterday = saved.lastDone && dayNumber(today) - dayNumber(new Date(y, m - 1, d)) === 1;
  saved.streak = playedYesterday ? saved.streak + 1 : 1;
  saved.played++;
  saved.best = Math.max(saved.best, total);
  saved.lastDone = dateKey(today);
  writeSaved();
}

// ---- Practice ----

function startPractice() {
  location.href = "index.html?practice"; // reloads with a new random set
}
document.getElementById("practice").addEventListener("click", startPractice);
document.getElementById("practice-again").addEventListener("click", startPractice);

// ---- Start ----

document.getElementById("puzzle-date").textContent = isPractice
  ? "Practice"
  : today.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
document.getElementById("practice-controls").hidden = !isPractice;

// Daily game: bring back any rounds already played today.
let pending;
if (!isPractice && saved.progress && saved.progress.date === dateKey(today)) {
  results.push(...saved.progress.results);
  roundIndex = results.length;
  pending = saved.progress.pending;
}
if (roundIndex < rounds.length) {
  showRound(pending);
} else {
  showEnd();
}
