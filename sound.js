// 8-bit sound effects, made in code with the browser's Web Audio API (no sound files).
// Off by default; the speaker button turns them on, and the choice is remembered.

const SOUND_KEY = "deadline-sound";
let soundOn = false;
try {
  soundOn = localStorage.getItem(SOUND_KEY) === "on";
} catch (e) {
  // Storage blocked: sound just starts off every time.
}

let audio = null; // created on first use (browsers only allow sound after a click/tap)

// One beep: frequency in Hz, length in seconds, starting `delay` seconds from now.
// slideTo = frequency to slide toward (for booms and swoops).
function beep(freq, length, delay, slideTo, wave) {
  const start = audio.currentTime + (delay || 0);
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = wave || "square";
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + length);
  gain.gain.setValueAtTime(0.08, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + length);
}

// name: "click", "blip", "ding", "boom", or for the shot: "draw" (string creaks back),
// "twang" (let go), "thunk" (arrow hits).
function playSound(name) {
  if (!soundOn) return;
  try {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    if (name === "click") beep(440, 0.05);
    if (name === "blip") beep(880, 0.03);
    if (name === "ding") { beep(988, 0.12); beep(1319, 0.3, 0.12); }
    if (name === "boom") { beep(160, 0.5, 0, 30, "sawtooth"); beep(90, 0.6, 0.05, 20); }
    if (name === "draw") {
      for (let i = 0; i < 6; i++) beep(140 + i * 30, 0.04, i * 0.12, null, "sawtooth");
    }
    if (name === "twang") beep(700, 0.18, 0, 160, "triangle");
    if (name === "thunk") { beep(180, 0.1, 0, 50); beep(90, 0.08, 0, 40, "triangle"); }
  } catch (e) {
    // No sound support: stay quiet.
  }
}

const soundButton = document.getElementById("sound");

function showSoundButton() {
  soundButton.textContent = soundOn ? "🔊" : "🔇";
  soundButton.setAttribute("aria-label", soundOn ? "Sound on (tap to mute)" : "Sound off (tap to turn on)");
}

soundButton.addEventListener("click", function () {
  soundOn = !soundOn;
  try {
    localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off");
  } catch (e) {
    // Storage blocked: works for this visit only.
  }
  showSoundButton();
  playSound("ding");
});

showSoundButton();
