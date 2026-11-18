// Pixel art for Deadline: the clock guy, the archery result scene, confetti and
// the other little animations. Sprites are text grids: one letter = one pixel
// (the letter picks the color from COLORS), "." = see-through.

const PIXEL = 4; // screen pixels per art pixel in the archery scene

const COLORS = {
  K: "#0d0420", // outline
  P: "#ff2e88", // pink
  W: "#f2f2f2", // white
  D: "#1a0b2e", // dark (eyes, mouth)
  Y: "#f9f871", // yellow
  C: "#2de2e6", // cyan
  O: "#ff9f1c", // orange
  L: "#a68bd1", // lavender
};

// Players who ask their device for less motion get the final picture right away.
const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- Clock guy: bells on top, a face, and legs, mixed and matched per frame ----

const BELLS = {
  still: [".Y.....Y.", "YYY...YYY"],
  ring: ["Y.......Y", ".YY...YY."],
};
const FACES = {
  plain: [".KKKKKKK.", "KPWWWWWPK", "KPWDWDWPK", "KPWWWWWPK", "KPWDDDWPK", "KPWWWWWPK", ".KKKKKKK."],
  happy: [".KKKKKKK.", "KPWWWWWPK", "KPWDWDWPK", "KPDWWWDPK", "KPWDDDWPK", "KPWWWWWPK", ".KKKKKKK."],
  sad: [".KKKKKKK.", "KPWWWWWPK", "KPWDWDWPK", "KPWWWWWPK", "KPWDDDWPK", "KPDWWWDPK", ".KKKKKKK."],
  shock: [".KKKKKKK.", "KPWWWWWPK", "KPDWWWDPK", "KPWWWWWPK", "KPWWDWWPK", "KPWWWWWPK", ".KKKKKKK."],
};
const LEGS = {
  stand: ["..K...K..", "..K...K.."],
  tap: ["..K...K..", "..K......"],
  run1: ["..K...K..", ".K.....K."],
  run2: ["...K.K...", "...K.K..."],
};

// 9 wide x 11 tall.
function clockGuy(face, legs, bells) {
  return BELLS[bells || "still"].concat(FACES[face], LEGS[legs]);
}

// Bow held in front of clock guy (11 tall): string (L) on the left, curve (Y) on the right.
// Drawing it back pulls the string toward him in steps; the curve stays put.
// dx = where the sprite starts (from clock guy's left edge), head = where the nocked arrow's tip sits.
const BOWS = {
  rest: { dx: 9, head: 17, rows: ["LY..", "L.Y.", "L..Y", "L..Y", "L..Y", "L..Y", "L..Y", "L..Y", "L..Y", "L.Y.", "LY.."] },
  half: { dx: 8, head: 16, rows: ["..Y..", "..LY.", ".L..Y", ".L..Y", "L...Y", "L...Y", "L...Y", ".L..Y", ".L..Y", "..LY.", "..Y.."] },
  full: { dx: 7, head: 15, rows: ["...Y..", "..L.Y.", "..L..Y", ".L...Y", ".L...Y", "L....Y", ".L...Y", ".L...Y", "..L..Y", "..L.Y.", "...Y.."] },
  // Just after letting go: the string bulges forward for a moment.
  twang: { dx: 9, head: 17, rows: ["LY..", "L.Y.", "L..Y", ".L.Y", ".L.Y", ".L.Y", ".L.Y", ".L.Y", "L..Y", "L.Y.", "LY.."] },
};

function drawSprite(ctx, rows, x, y) {
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const color = COLORS[rows[r][c]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + c, y + r, 1, 1);
    }
  }
}

// Arrow 9 pixels long with its head at (hx, hy), pointing along (vx, vy).
// White head, orange shaft, cyan feathers: shows up on the target and the background.
function drawArrow(ctx, hx, hy, vx, vy) {
  const len = Math.hypot(vx, vy) || 1;
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i === 0 ? COLORS.W : i >= 7 ? COLORS.C : COLORS.O;
    ctx.fillRect(Math.round(hx - vx / len * i), Math.round(hy - vy / len * i), 1, 1);
  }
}

// Round target, drawn pixel by pixel: pink, white, cyan, white rings, yellow middle.
function drawTarget(ctx, cx, cy, R) {
  const rings = [[1.5, COLORS.Y], [R * 0.4, COLORS.W], [R * 0.6, COLORS.C], [R * 0.8, COLORS.W], [R + 0.5, COLORS.P]];
  for (let y = -R; y <= R; y++) {
    for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y);
      const ring = rings.find(function (r) { return d <= r[0]; });
      if (!ring) continue;
      ctx.fillStyle = ring[1];
      ctx.fillRect(cx + x, cy + y, 1, 1);
    }
  }
}

// ---- The archery range: a full-screen pixel scene behind the whole game ----

// Blocky cloud (S = shadow under the white).
const CLOUD = ["...WWWW.....", ".WWWWWWWWW..", "WWWWWWWWWWWW", ".SSSSSSSSSS."];
COLORS.S = "#cdeeff";

const scene = {
  canvas: document.getElementById("scene"),
  face: "plain",   // clock guy's face
  legs: "stand",
  bells: "still",
  bow: BOWS.rest,
  offset: 0,       // clock guy nudged left/right (shaking at full draw, recoil)
  nocked: true,    // arrow resting on the bow (before shooting)
  shot: null,      // { path, t, bust }: the arrow in flight (t 0..1) or landed (t = 1)
  wobble: 0,       // target shake after a hit
  dust: null,      // dust puff where a short arrow hits the grass (0..1 = how far along)
  busy: false,     // an animation is running
  skip: false,     // player asked to skip to the end
};

// Tiny repeatable random numbers, so the grass looks the same every redraw.
function seeded(n) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

// Sizes everything to the window and paints the background (sky, clouds, hills, grass)
// once into an offscreen canvas; drawScene copies it each frame.
function layoutScene() {
  const W = Math.ceil(window.innerWidth / PIXEL);
  const H = Math.ceil(window.innerHeight / PIXEL);
  const c = scene.canvas;
  c.width = W;
  c.height = H;
  c.style.width = W * PIXEL + "px";
  c.style.height = H * PIXEL + "px";
  scene.W = W;
  scene.H = H;
  scene.ground = Math.round(H * 0.8);
  scene.R = 11; // target radius
  scene.cx = W - scene.R - Math.max(4, Math.round(W * 0.06));
  scene.cy = scene.ground - scene.R - 6;
  scene.guyX = Math.max(3, Math.round(W * 0.06));
  scene.guyY = scene.ground - 11;

  const bg = document.createElement("canvas");
  bg.width = W;
  bg.height = H;
  const b = bg.getContext("2d");
  const ground = scene.ground;

  // Sky: 4 bands, darker at the top.
  ["#3aa8ff", "#57b8ff", "#78c8ff", "#9dd9ff"].forEach(function (color, i) {
    b.fillStyle = color;
    b.fillRect(0, Math.floor(ground * i / 4), W, Math.ceil(ground / 4));
  });
  drawSprite(b, CLOUD, Math.round(W * 0.08), Math.round(H * 0.06));
  drawSprite(b, CLOUD, Math.round(W * 0.55), Math.round(H * 0.14));
  drawSprite(b, CLOUD, Math.round(W * 0.82), Math.round(H * 0.04));

  // Rolling hills in the distance.
  b.fillStyle = "#19b85c";
  for (let x = 0; x < W; x++) {
    const h = 5 + Math.round(3 * Math.sin(x / 9) + 2 * Math.sin(x / 4.3));
    b.fillRect(x, ground - h, 1, h);
  }

  // Grass: bright top edge with tufts, speckles below.
  b.fillStyle = "#2ee66b";
  b.fillRect(0, ground, W, H - ground);
  b.fillStyle = "#7dff9e";
  b.fillRect(0, ground, W, 1);
  for (let x = 0; x < W; x++) {
    if (seeded(x) < 0.25) b.fillRect(x, ground - 1 - (seeded(x + 99) < 0.4 ? 1 : 0), 1, 2);
  }
  b.fillStyle = "#21c95a";
  for (let y = ground + 3; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (seeded(x * 7 + y * 131) < 0.04) b.fillRect(x, y, 2, 1);
    }
  }
  scene.bg = bg;
  drawScene();
}

function drawScene() {
  const s = scene;
  const ctx = s.canvas.getContext("2d");
  ctx.drawImage(s.bg, 0, 0);

  // Target on a wooden stand.
  const tx = s.cx + s.wobble;
  ctx.fillStyle = "#8a5a2b";
  ctx.fillRect(tx - 6, s.cy + s.R - 2, 2, s.ground - s.cy - s.R + 2);
  ctx.fillRect(tx + 5, s.cy + s.R - 2, 2, s.ground - s.cy - s.R + 2);
  drawTarget(ctx, tx, s.cy, s.R);

  const gx = s.guyX + s.offset;
  drawSprite(ctx, clockGuy(s.face, s.legs, s.bells), gx, s.guyY);
  drawSprite(ctx, s.bow.rows, gx + s.bow.dx, s.guyY);
  if (s.nocked) drawArrow(ctx, gx + s.bow.head, s.guyY + 5, 1, 0);

  if (s.shot) {
    // Dotted trail behind the arrow, then the arrow itself.
    const path = arrowPath(s.shot.answer, s.shot.target);
    ctx.fillStyle = COLORS.W;
    for (let t = 0.035; t < s.shot.t - 0.04; t += 0.035) {
      const p = path(t);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    // Dust kicked up where a short arrow lands: specks fly out and up, then fade.
    if (s.dust !== null && s.dust < 1) {
      const end = path(1);
      ctx.fillStyle = "#d9c08a";
      for (let k = 0; k < 6; k++) {
        const side = k - 2.5;
        ctx.fillRect(Math.round(end.x + side * (1 + s.dust * 3)),
          Math.round(end.y - 1 - s.dust * 4 * (1 - Math.abs(side) / 3)), 1, 1);
      }
    }
    if (!(s.shot.answer > s.shot.target && s.shot.t >= 1)) {
      const a = path(s.shot.t);
      drawArrow(ctx, a.x + (s.shot.t >= 1 ? s.wobble : 0), a.y, a.vx, a.vy);
    }
  }
}

// The arrow's flight for an answer, from the bow to where it lands. Worked out from the
// current layout each time, so it still lines up after the window is resized.
// Returns a function: t (0 = on the bow, 1 = landed) -> position and direction.
function arrowPath(answer, target) {
  const s = scene;
  const startX = s.guyX + 17; // arrow head on the bow
  const startY = s.guyY + 5;
  const yearsUnder = target - answer;
  const bust = yearsUnder < 0;
  let endX = s.cx;
  let endY = s.cy;
  if (bust) { endX = s.W + 15; endY = -10; }
  else if (yearsUnder > 30) { endX = s.cx - s.R - 10; endY = s.ground + 1; }
  else if (yearsUnder > 0) endY = s.cy + Math.max(2, Math.round(yearsUnder / 30 * (s.R - 1)));
  const arc = Math.max(10, (s.cx - startX) * (bust ? 0.35 : 0.18)); // how high the path bows up
  return function (t) {
    return {
      x: startX + (endX - startX) * t,
      y: startY + (endY - startY) * t - arc * 4 * t * (1 - t),
      vx: endX - startX,
      vy: (endY - startY) - arc * 4 * (1 - 2 * t),
    };
  };
}

// Back to the waiting pose for a new round: arrow on the bow, no shot.
function resetScene() {
  Object.assign(scene, {
    face: "plain", legs: "stand", bells: "still", bow: BOWS.rest, offset: 0,
    nocked: true, shot: null, wobble: 0, dust: null,
  });
  drawScene();
}

// Tap or Enter during the shot jumps straight to where the arrow lands.
function skipArchery() {
  if (scene.busy) scene.skip = true;
}

// The whole range bumps on impact (bigger for a bullseye).
function jolt(big) {
  const c = scene.canvas;
  c.classList.remove("jolt", "jolt-big");
  void c.offsetWidth; // restart the animation if it's already running
  c.classList.add(big ? "jolt-big" : "jolt");
}

// Clock guy shoots across the screen. Under = the arrow hits low (lower the further
// under, outer ring at 30 years); more than 30 under = falls short into the grass;
// bullseye = dead center; over the deadline (bust) = sails over the top.
// Calls onDone when the animation is finished.
function playArchery(answer, target, onDone) {
  const s = scene;
  const yearsUnder = target - answer;
  const bust = yearsUnder < 0;
  const bullseye = yearsUnder === 0;
  const short = yearsUnder > 30; // falls into the grass
  const finalFace = bullseye || yearsUnder <= 5 ? "happy" : bust ? "shock" : yearsUnder > 15 ? "sad" : "plain";

  function land() {
    Object.assign(s, {
      face: finalFace, legs: "stand", bells: "still", bow: BOWS.rest, offset: 0,
      nocked: false, wobble: 0, dust: null, busy: false, skip: false,
    });
    s.shot = { answer: answer, target: target, t: 1 };
    drawScene();
    onDone();
  }
  if (reducedMotion) {
    land();
    return;
  }

  const PULL = 700;   // drawing the string back, in 3 steps
  const HOLD = 350;   // full draw: bells ring, he shakes
  const FLIGHT = 750; // arrow in the air
  const STOP = 100;   // freeze-frame on impact
  const AFTER = bullseye ? 500 : 300; // target wobbles / dust settles
  const RELEASE = PULL + HOLD;
  const IMPACT = RELEASE + FLIGHT;
  const startTime = performance.now();
  const done = {}; // one-time moments (sounds, impact) that already happened
  function once(name, fn) {
    if (!done[name]) { done[name] = true; fn(); }
  }
  Object.assign(s, { busy: true, skip: false, face: "plain", legs: "stand" });

  function frame(now) {
    const t = now - startTime;
    if (s.skip || t >= IMPACT + STOP + AFTER) {
      land();
      return;
    }
    if (t < RELEASE) {
      // Pull back, then hold at full draw with the alarm bells ringing.
      once("draw", function () { playSound("draw"); });
      const holding = t >= PULL;
      s.bow = t < PULL / 3 ? BOWS.rest : t < PULL * 2 / 3 ? BOWS.half : BOWS.full;
      s.nocked = true;
      s.shot = null;
      s.bells = holding && Math.floor(t / 80) % 2 ? "ring" : "still";
      s.offset = holding && Math.floor(t / 50) % 2 ? -1 : 0;
    } else if (t < IMPACT) {
      // Let go: string twangs, he recoils, the arrow leaves fast and slows as it arcs.
      once("twang", function () { playSound("twang"); });
      const since = t - RELEASE;
      s.nocked = false;
      s.bells = "still";
      s.bow = since < 160 && Math.floor(since / 40) % 2 === 0 ? BOWS.twang : BOWS.rest;
      s.offset = since < 120 ? -1 : 0;
      const u = since / FLIGHT;
      s.shot = { answer: answer, target: target, t: u * (1.4 - 0.4 * u) };
    } else {
      // Impact: freeze for a moment, then the target wobbles (or dust flies).
      once("impact", function () {
        if (!bust) { playSound("thunk"); jolt(bullseye); }
      });
      Object.assign(s, { face: finalFace, bow: BOWS.rest, offset: 0 });
      s.shot = { answer: answer, target: target, t: 1 };
      const after = t - IMPACT - STOP;
      if (after >= 0 && !bust) {
        if (short) {
          s.dust = after / AFTER;
        } else {
          const side = Math.floor(after / 50) % 2 ? 1 : -1;
          s.wobble = after < AFTER * 0.8 ? side * (bullseye ? 2 : 1) : 0;
        }
      }
    }
    drawScene();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

window.addEventListener("resize", layoutScene);
layoutScene();

// While waiting for an answer, clock guy taps his foot.
if (!reducedMotion) {
  setInterval(function () {
    if (scene.busy || scene.shot) return;
    scene.legs = scene.legs === "stand" ? "tap" : "stand";
    drawScene();
  }, 500);
}

// ---- Score pop, confetti, shake ----

// Counts "+0" up to "+score", calling onTick now and then (for blip sounds).
function tickScore(el, score, onTick) {
  if (reducedMotion || score === 0) {
    el.textContent = "+" + score;
    return;
  }
  const steps = 15;
  let i = 0;
  const timer = setInterval(function () {
    i++;
    el.textContent = "+" + Math.round(score * i / steps);
    if (i % 3 === 0) onTick();
    if (i === steps) clearInterval(timer);
  }, 40);
}

// A burst of little falling squares inside the element.
function confetti(container) {
  if (reducedMotion) return;
  const colors = [COLORS.P, COLORS.C, COLORS.Y, COLORS.W];
  for (let i = 0; i < 30; i++) {
    const bit = document.createElement("span");
    bit.className = "confetti";
    bit.style.left = Math.random() * 100 + "%";
    bit.style.background = colors[i % colors.length];
    bit.style.animationDelay = Math.random() * 0.2 + "s";
    bit.style.setProperty("--drift", (Math.random() * 60 - 30) + "px");
    container.appendChild(bit);
    setTimeout(function () { bit.remove(); }, 1600);
  }
}

// Quick shake + pink flash for a bust.
function shake() {
  if (reducedMotion) return;
  const main = document.querySelector("main");
  main.classList.remove("shake");
  void main.offsetWidth; // restart the animation if it's already running
  main.classList.add("shake");
  const flash = document.createElement("div");
  flash.className = "flash";
  document.body.appendChild(flash);
  setTimeout(function () { flash.remove(); main.classList.remove("shake"); }, 500);
}

// ---- Mascot: idles by the title, reacts on the end screen ----

// pose: "idle" (taps foot), "dance", or "slump".
function startMascot(canvas, pose) {
  const ctx = canvas.getContext("2d");
  let step = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (pose === "dance") {
      drawSprite(ctx, clockGuy("happy", step ? "run1" : "run2", step ? "ring" : "still"), 1, 1 + step);
    } else if (pose === "slump") {
      drawSprite(ctx, clockGuy("sad", "stand"), 1, 2);
    } else {
      drawSprite(ctx, clockGuy("plain", step ? "tap" : "stand"), 1, 1);
    }
    step = 1 - step;
  }
  draw();
  if (!reducedMotion && pose !== "slump") return setInterval(draw, pose === "dance" ? 250 : 500);
  return null;
}

startMascot(document.getElementById("mascot"), "idle");
