// Be the Hero: a picture story the child plays by tapping and dragging.
// The whole story lives in story.json: a list of beats played in order. Each beat has a picture
// and a line the narrator says, and a "kind" that says what the child does:
//   (no kind)  just listen
//   "cards"    tap one of the cards
//   "drag"     drag one of the cards onto a spot in the picture
//   "tap"      tap a spot in the picture (with several spots, only one is right: a find game)
//   "reward"   drag a treat to each friend in the picture
//   "fork"     tap one of 2 cards, and each card leads to a different scene: its "goto" is that
//              scene's id. So the child's choice changes the story.
//   "taps"     tap one "spot" again and again: each tap shows the next of the "stages"
//              [{picture, say?}], like an egg cracking a little more until it hatches
//   "bubbles"  tap anywhere: each tap quacks and shows the next speech bubble, said in "voice"
//   "fly"      no tap: a character flies away, frame by frame (see fly() below)
//   "pan"      no tap: the camera moves up into the sky after Ducki (see panUp() below)
//   "grow"     no tap: a time-lapse, Ducki grows up into a swan while flying (see grow() below)
//   "map"      tap one of the round picture buttons on a map; its "goto" says where the story goes
//   "arrive"   no tap: the swan flies in and lands, the penguin cries (see arrive() below)
//   "neck"     drag the swan's head: its neck stretches; over the pit, the story goes on
//   "dive"     drag the head side to side past ice spikes, down to the bottom of the pit
//   "draw"     draw something with a finger, then tap the tick. A later "reward" can give the
//              drawing as its treat: "treat": {"drawn": "<the draw beat's id>", "picture": ...}
//              (the picture is used if the child didn't draw).
// Any beat may say "fade": true (fade softly into its picture) and "wait": milliseconds to look
// at the picture before the story goes on.
// Beats play in order, unless a beat says "next": the id of the scene to go to after it, or
// "end" to end the story there. That's how the two paths of a fork meet again (or end apart).
// The look lives in look.css. The narrator's recordings live in voices/ (npm run voices).
import { speak } from "./kit.js";

const HINT_AFTER = 6000;  // quiet this long: the narrator gives the beat's "hint"
const AUTO_AFTER = 12000; // quiet this long: the hint is said again (the game waits for the child)

const world = document.querySelector(".world");
const backdrop = document.querySelector(".backdrop");
const spots = document.querySelector(".spots");
const caption = document.querySelector(".caption");
const cards = document.querySelector(".cards");
const start = document.querySelector(".start");
const title = document.querySelector(".title");
const again = document.querySelector(".again");

const story = await (await fetch("story.json")).json();
// The title, in the look of the old film title (refs/general/compose.webp): a small "The", the
// middle words in a tall elegant serif, the last word in a flowing gold script, with twinkles.
function setTitle(text) {
  const words = text.split(" ");
  title.replaceChildren();
  const part = (cls, t) => { const el = document.createElement("span"); el.className = cls; el.textContent = t; title.append(el); };
  if (words.length > 1 && /^the$/i.test(words[0])) part("t-small", words.shift());
  if (words.length > 1) part("t-serif", words.slice(0, -1).join(" "));
  part("t-script", words.at(-1));
  title.setAttribute("aria-label", text);
  for (let i = 0; i < 5; i++) { const star = document.createElement("i"); star.className = "twinkle"; title.append(star); }
}
document.title = story.title;
setTitle(story.title);

// ---- The narrator -------------------------------------------------------------------------
// Which recording goes with which line. No recording yet: the browser's voice reads instead.
const narrator = story.narrator || "Charlotte";
const recordings = await fetch("voices/manifest.json").then((r) => (r.ok ? r.json() : {}), () => ({}));
const voice = new Audio();
document.addEventListener("dragstart", (e) => e.preventDefault()); // no ghost pictures when dragging with a mouse

// ---- Background music ("music" in story.json): loops softly the whole game, and gets quieter
// while someone speaks, so every line is easy to hear. It starts with the Play button (browsers
// only play sound after a tap).
const music = story.music ? Object.assign(new Audio(story.music), { loop: true, volume: 0 }) : null;
const LOUD = story.musicVolume ?? 0.3, SOFT = LOUD * (story.musicUnderVoice ?? 0.35); // much softer under a voice
let musicTo = LOUD, musicFade = null;
function musicLevel(to) {
  if (!music) return;
  musicTo = to;
  clearInterval(musicFade);
  musicFade = setInterval(() => {
    const v = music.volume + Math.sign(musicTo - music.volume) * 0.02;
    if (Math.abs(musicTo - music.volume) <= 0.02) { music.volume = musicTo; clearInterval(musicFade); } else music.volume = Math.min(1, Math.max(0, v));
  }, 30);
}
function startMusic() {
  if (!music) return;
  music.play().catch(() => {});
  musicLevel(LOUD);
}
// if the browser did not let it start (e.g. after "back to the map"), the first tap starts it
if (music) addEventListener("pointerdown", () => { if (music.paused) startMusic(); });

function say(line, who = narrator) {
  if (!line) return Promise.resolve();
  musicLevel(SOFT);
  return sayNow(line, who).finally(() => musicLevel(LOUD));
}
function sayNow(line, who) {
  const file = recordings[`${who}|${line}`];
  if (!file) return speak(line);
  return new Promise((resolve) => {
    voice.onended = voice.onerror = voice.onpause = () => resolve();
    voice.src = `voices/${file}`;
    voice.play().catch(() => resolve());
  });
}

function hush() {
  voice.pause();
  speechSynthesis.cancel();
}

// ---- The picture --------------------------------------------------------------------------
// The world is the picture's own size, scaled to cover the screen, so a spot at x: 50, y: 40
// (percent of the picture) stays on the same thing on any screen.
function fit() {
  const w = backdrop.naturalWidth || 16;
  const h = backdrop.naturalHeight || 9;
  const scale = Math.max(innerWidth / w, innerHeight / h);
  world.style.width = `${w * scale}px`;
  world.style.height = `${h * scale}px`;
}
backdrop.addEventListener("load", fit);
addEventListener("resize", fit);

// Animation frames of the background (a crying penguin...): each picture is loaded once into its
// own layer over the picture, and only shown when it is ready, so switching never blinks.
const layers = new Map();
function layerOf(src) {
  let el = layers.get(src);
  if (!el) {
    el = new Image();
    el.className = "frame-layer";
    el.alt = "";
    el.style.visibility = "hidden";
    el.src = src;
    backdrop.after(el);
    layers.set(src, el);
  }
  return el;
}
let wanted = null; // the frame that should be showing
function showFrame(src) {
  wanted = src;
  const el = layerOf(src);
  if (!el.complete) { el.onload = () => { if (wanted === src) showFrame(src); }; return; } // not ready yet: keep the last one
  for (const [k, e] of layers) e.style.visibility = k === src ? "visible" : "hidden";
}
const preloadFrames = (list) => (list || []).forEach(layerOf); // loaded now, shown only when asked
function clearFrames() { layers.forEach((e) => e.remove()); layers.clear(); wanted = null; }

// A beat with "fade": true fades softly from the last picture into its own.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function fadeTo(picture) {
  const old = backdrop.cloneNode();
  old.className = "fading";
  world.append(old);
  backdrop.src = picture;
  const go = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    old.classList.add("out");
    setTimeout(() => old.remove(), 1200);
  }));
  backdrop.decode().then(go, go);
  setTimeout(() => old.remove(), 4000); // in case the fade never got to start
}

function show(picture, line, fade, who) {
  if (picture && !backdrop.src.endsWith(picture)) {
    if (fade && backdrop.src && !calm.matches) fadeTo(picture);
    else backdrop.src = picture;
  }
  caption.textContent = story.subtitles === false ? "" : line || ""; // "subtitles": false = voice only
  return say(line, who);
}

// Puts a round spot on the picture. x, y and size are percent of the picture's width/height.
function spot({ x, y, size = 12 }, className) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `spot ${className}`;
  el.style.left = `${x}%`;
  el.style.top = `${y}%`;
  el.style.width = `${size}%`;
  spots.append(el);
  return el;
}

// Calls "auto" if the child does nothing for a while, after saying the beat's hint.
// Returns a function that restarts the wait (call it on every touch) and one that stops it.
// The instruction for what to do now, written at the top of the screen in a yellow oval
// (the same oval as a card question). No text: it goes away.
let currentBeat = null;
function instruct(text) {
  const scene = document.querySelector(".scene");
  let el = scene.querySelector(".ask.tell");
  if (!text) { el?.remove(); return; }
  if (scene.querySelector(".ask:not(.tell)")) return; // a card question is already up there
  if (!el) { el = document.createElement("p"); el.className = "ask tell"; scene.append(el); }
  el.textContent = text;
}

function idle(beat, auto) {
  if (beat !== currentBeat && beat.hint) instruct(beat.hint); // a new step inside a game: its own words
  // The hint is said once at most: after a quiet while ("HINT_AFTER"), or right away if the beat
  // has "sayHint". Once the child has done anything in the step (restart), it is never said again.
  let hint, pick, said = false, touched = false;
  const speaking = () => !voice.paused || speechSynthesis.speaking;
  const sayOnce = () => { if (!said && !touched && !speaking()) { said = true; say(beat.hint); } };
  const schedule = () => {
    clearTimeout(hint);
    clearTimeout(pick);
    if (!said && !touched) hint = setTimeout(sayOnce, HINT_AFTER);
    // the game never goes on by itself: it waits for the child
    // (story.json "autoHelp": true brings back the old help: after a while it does the step for the child)
    if (story.autoHelp) pick = setTimeout(auto, AUTO_AFTER);
  };
  let first = true;
  const restart = () => { if (!first) touched = true; first = false; schedule(); };
  if (beat.sayHint && beat.hint) { said = true; say(beat.hint); }
  restart();
  return { restart, stop: () => { clearTimeout(hint); clearTimeout(pick); instruct(null); } };
}

// A wrong try: wiggle, say the beat's "miss" line, and after two misses make the right spot glow.
function miss(beat, el, right, count) {
  el.classList.remove("nope");
  void el.offsetWidth; // restart the wiggle
  el.classList.add("nope");
  say(beat.miss);
  if (count >= 2 && right) right.classList.add("glow");
}

// Lets the child drag an element. Calls onDrop(target) with the target under the finger, or null.
function draggable(el, targets, onDrop) {
  el.addEventListener("pointerdown", (down) => {
    down.preventDefault();
    el.setPointerCapture(down.pointerId);
    el.classList.add("dragging");
    const move = (e) => { el.style.translate = `${e.clientX - down.clientX}px ${e.clientY - down.clientY}px`; };
    const up = (e) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.classList.remove("dragging");
      el.style.translate = "";
      const target = targets().find((t) => {
        const r = t.getBoundingClientRect();
        return Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < r.width * 0.6;
      });
      onDrop(target || null, Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY));
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  });
}

function cardButton(card) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "card";
  const img = document.createElement("img");
  img.src = card.picture;
  img.alt = "";
  img.draggable = false;
  button.append(img);
  if (card.label) button.append(card.label);
  return button;
}

// ---- What the child does ------------------------------------------------------------------

// "cards": tap a card.
function tapCard(beat) {
  return new Promise((resolve) => {
    const pick = (card, button) => {
      wait.stop();
      hush();
      button.classList.add("picked");
      setTimeout(() => resolve(card), 400);
    };
    const buttons = beat.cards.map((card) => {
      const button = cardButton(card);
      button.addEventListener("click", () => pick(card, button));
      return button;
    });
    cards.replaceChildren(...buttons);
    const d = beat.default ?? 0;
    const wait = idle(beat, () => pick(beat.cards[d], buttons[d]));
  });
}

// "drag": drag a card onto the target spot.
function dragCard(beat) {
  return new Promise((resolve) => {
    const target = spot(beat.target, "goal");
    let misses = 0;
    const pick = (card, button) => {
      wait.stop();
      hush();
      button.classList.add("picked");
      target.classList.add("happy");
      setTimeout(() => resolve(card), 500);
    };
    const buttons = beat.cards.map((card) => {
      const button = cardButton(card);
      draggable(button, () => [target], (hit, moved) => {
        wait.restart();
        if (hit) return pick(card, button);
        if (moved < 10) return say(beat.hint); // a tap, not a drag: remind them to drag
        miss(beat, target, target, ++misses);
      });
      return button;
    });
    cards.replaceChildren(...buttons);
    const d = beat.default ?? 0;
    const wait = idle(beat, () => pick(beat.cards[d], buttons[d]));
  });
}

// "tap": tap the right spot. With one spot it's simply "tap here"; with more it's a find game.
function tapSpot(beat) {
  return new Promise((resolve) => {
    const single = beat.spots.length === 1;
    let misses = 0;
    let right;
    const done = (el) => {
      wait.stop();
      hush();
      el.classList.add("happy");
      setTimeout(resolve, 500);
    };
    for (const s of beat.spots) {
      const el = spot(s, single ? "ring" : "hidden");
      if (single || s.right) right = el;
      el.addEventListener("click", () => {
        wait.restart();
        if (el === right) done(el);
        else miss(beat, el, right, ++misses);
      });
    }
    const wait = idle(beat, () => done(right));
  });
}

// A short "crack!" sound, made in the browser (no file needed).
let sound;
function crack(loud = 1) {
  sound ||= new AudioContext();
  const length = sound.sampleRate * 0.12;
  const buffer = sound.createBuffer(1, length, sound.sampleRate);
  const data = buffer.getChannelData(0);
  for (let n = 0; n < length; n++) data[n] = (Math.random() * 2 - 1) * (1 - n / length) ** 3;
  const source = sound.createBufferSource();
  const level = sound.createGain();
  level.gain.value = 0.5 * loud;
  source.buffer = buffer;
  source.connect(level).connect(sound.destination);
  source.start();
}

// "taps": tap the same spot again and again. Every tap shows the next of the beat's "stages"
// (a picture, and an optional line to say), like an egg that cracks a little more each time.
function tapStages(beat) {
  for (const stage of beat.stages) new Image().src = stage.picture; // load them now, so no flicker
  return new Promise((resolve) => {
    let step = 0;
    const el = spot(beat.spot, "ring");
    if (beat.spot.bare) el.classList.add("bare"); // "bare": no ring on the egg, it is tapped all the same
    let label; // "label": a few words above the spot, gone after the first tap
    if (beat.label) {
      label = document.createElement("p");
      label.className = "tap-label";
      label.textContent = beat.label.text;
      label.style.left = `${beat.label.x ?? beat.spot.x}%`;
      label.style.top = `${beat.label.y}%`;
      spots.append(label);
    }
    const tap = () => {
      wait.restart();
      if (label) { label.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: "forwards" }); label = null; }
      const stage = beat.stages[step++];
      const last = step === beat.stages.length;
      crack(last ? 1.6 : 1);
      el.classList.remove("happy");
      backdrop.classList.remove("shake");
      void el.offsetWidth; // restart the bounce
      el.classList.add("happy");
      backdrop.classList.add("shake");
      backdrop.src = stage.picture;
      if (stage.say) { hush(); show(null, stage.say); }
      if (last) {
        wait.stop();
        el.remove();
        setTimeout(resolve, beat.wait ?? 1200); // "wait": how long to look before the story goes on
      }
    };
    el.addEventListener("click", tap);
    const wait = idle(beat, tap); // nobody gets stuck: quiet for a while, the egg cracks by itself
  });
}

// "Quack, quack!", made in the browser. A duck's quack is a raspy, nasal buzz: a low buzzing
// tone that rattles fast (the rasp), shaped by two "nose" filters, rising a little then dropping.
function quack() {
  sound ||= new AudioContext();
  const now = sound.currentTime;
  const loud = sound.createDynamicsCompressor(); // keeps it loud without crackling
  const master = sound.createGain();
  master.gain.value = 2.2;
  master.connect(loud).connect(sound.destination);
  for (const [at, pitch] of [[0, 1], [0.3, 0.92]]) {
    const t = now + at;
    const len = 0.26;
    const buzz = sound.createOscillator();
    buzz.type = "sawtooth";
    buzz.frequency.setValueAtTime(330 * pitch, t);
    buzz.frequency.linearRampToValueAtTime(400 * pitch, t + 0.05);
    buzz.frequency.exponentialRampToValueAtTime(240 * pitch, t + len);
    // the rasp: the loudness rattles about 45 times a second
    const rasp = sound.createOscillator();
    const raspDepth = sound.createGain();
    const body = sound.createGain();
    rasp.frequency.value = 45;
    raspDepth.gain.value = 0.5;
    body.gain.value = 0.6;
    rasp.connect(raspDepth).connect(body.gain);
    // the nose: two resonances, like a duck's bill
    const out = sound.createGain();
    for (const [freq, q, gain] of [[950, 6, 1], [2300, 8, 0.6]]) {
      const nose = sound.createBiquadFilter();
      const g = sound.createGain();
      nose.type = "bandpass";
      nose.frequency.value = freq;
      nose.Q.value = q;
      g.gain.value = gain;
      body.connect(nose).connect(g).connect(out);
    }
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(1, t + 0.025);
    out.gain.setValueAtTime(1, t + len * 0.55);
    out.gain.exponentialRampToValueAtTime(0.0001, t + len);
    buzz.connect(body);
    out.connect(master);
    for (const o of [buzz, rasp]) { o.start(t); o.stop(t + len + 0.02); }
  }
}

// ---- Speech bubbles: the rules for the whole game --------------------------------------------
// Every speech bubble is drawn here (story.json "bubbleLook": {"color", "textColor", "width"}):
// 1. A little small, flat and two-dimensional: a soft, round, slightly wobbly oval with a rounded tail.
// 2. Yellow like the yellow ducklings (#f8d55b) or red like the mushrooms (#e2604a).
// 3. A thin dark brown line around it, a little see-through.
// 4. The words in dark brown (#3d2310), in the children's handwriting font, ALWAYS in the middle.
// The classic speech bubble: a round, soft oval with a neat curved tail down to the bottom left
// (its tip at 13%, 91%, where the bubble points). Flipped bubbles are mirrored.
const CLASSIC_BUBBLE = "M35.5 75.5A44 34 0 1 0 19.3 66.7Q19 80 13 91Q26 85 35.5 75.5Z";
const BUBBLE_LINE = "#3d2310"; // the thin line around every bubble: dark brown
const BUBBLE_DEFAULT = { color: "#f8d55b", text: "#3d2310" };

function hexToHsl(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const hsl = (h, s, l) => `hsl(${h.toFixed(0)} ${(s * 100).toFixed(0)}% ${(l * 100).toFixed(0)}%)`;
// Rule 2: the same colour, darker and a little softer.
function outlineOf(color) {
  const [h, s, l] = hexToHsl(color);
  return s < 0.08 ? hsl(215, 0.12, 0.55) : hsl(h, s * 0.6, l * 0.55); // white gets a soft cool grey
}
function textOf(color) {
  const [h, s, l] = hexToHsl(color);
  return hsl(h, Math.min(1, s * 0.7), Math.min(l, 0.5) * 0.35);
}

// A smooth closed wobbly path through points, as SVG.
function smooth(points) {
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${mid(points.at(-1), points[0]).map((v) => v.toFixed(1)).join(" ")}`;
  points.forEach((p, i) => {
    const m = mid(p, points[(i + 1) % points.length]);
    d += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  });
  return d + "Z";
}

// The bubble's shape: an oval whose edge wobbles a little, with a soft tail to the tip at (13, 91).
// "seed" makes each bubble its own organic blob; "brush" changes the edge a little, so the
// outline is thicker in some places and thinner in others.
function bubbleShape(grow, seed, brush = 0) {
  const pts = [];
  const N = 28;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    // soft and round: a full, cloud-like oval that only breathes a little
    const wobble = 1 + 0.03 * Math.sin(a * 2 + seed) + 0.018 * Math.sin(a * 3 + seed * 1.7)
      + 0.008 * Math.sin(a * 4 + brush);
    const x = 52 + Math.cos(a) * (43 + grow) * wobble;
    const y = 44 + Math.sin(a) * (34 + grow) * wobble;
    // the tail leaves the oval at the bottom left (angles around 125-150 degrees)
    const deg = (a * 180) / Math.PI;
    if (deg > 118 && deg < 158) {
      if (Math.abs(deg - 131) < 9) { // the tail: in, to a soft round tip, and back out
        pts.push([26 - grow * 0.3, 76 + grow * 0.2], [20 - grow * 0.6, 85 + grow * 0.3],
          [11 - grow * 0.9, 92.5 + grow * 0.6], [17 - grow * 0.2, 92 + grow * 0.7], [25 + grow * 0.1, 87 + grow * 0.5],
          [33 + grow * 0.2, 80 + grow * 0.5]); // the tail: a soft curving swoosh with a round tip
      }
      continue;
    }
    pts.push([x, y]);
  }
  return smooth(pts);
}

const bubbleCache = new Map();
function bubbleImage(color, seed = 0.4) {
  const key = `${color}|${seed}`;
  if (bubbleCache.has(key)) return bubbleCache.get(key);
  // the bubble rule: flat and 2D, one soft colour, a thin see-through dark brown line around it
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 108">
  <path d="${CLASSIC_BUBBLE}" fill="${color}" stroke="${BUBBLE_LINE}" stroke-opacity="0.6" stroke-width="1.7" stroke-linejoin="round"/>
</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  bubbleCache.set(key, url);
  return url;
}

// A speech bubble element. "look" = {color, textColor, size} from story.json; "flip" points the tail right.
function makeBubble({ text, x, y, flip }, look = {}) {
  const color = look.color || BUBBLE_DEFAULT.color;
  const el = document.createElement("div");
  el.className = `bubble${flip ? " flip" : ""}`;
  el.style.left = `${x}%`;
  el.style.top = `${y}%`;
  // every bubble gets its own organic shape, from its words
  const seed = [...text].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 997, 7) / 97;
  el.style.setProperty("--bubble-img", bubbleImage(color, +seed.toFixed(2)));
  if (look.width) el.style.width = look.width; // the size of the one speaking
  el.style.setProperty("--bubble-text", look.textColor || (look.color ? textOf(color) : BUBBLE_DEFAULT.text));
  if (look.size) el.style.setProperty("--bubble-font", look.size);
  el.innerHTML = "<span></span>";
  el.firstChild.textContent = text;
  const fit = () => {
    const span = el.firstChild;
    if (!span.isConnected || !span.clientHeight) return;
    let size = parseFloat(getComputedStyle(span).fontSize);
    while ((span.scrollHeight > span.clientHeight + 1 || span.scrollWidth > span.clientWidth + 1) && size > 6) {
      size *= 0.92;
      span.style.fontSize = `${size}px`;
    }
  };
  setTimeout(fit, 0);
  setTimeout(fit, 300);
  document.fonts?.ready.then(() => setTimeout(fit, 0));
  return el;
}

// "bubbles": tap anywhere. Each tap quacks and shows the next speech bubble from the beat's
// "bubbles" [{text, x, y, flip?}] (x, y = where the bubble's tail points, just above a duck's
// head, in percent of the picture; "flip": true puts the bubble to the left of that point). The bubble's line is said in
// the beat's "voice". After the last bubble the story goes on.
let flyNow = false; // the child tapped right after the last duck spoke
// "auto": the ducks speak one after another by themselves, like a film (no taps needed)
async function autoBubbles(beat) {
  if (beat.sadAfter) preloadFrames([beat.sadAfter]);
  await later(beat.first ?? 1200);
  for (const bubble of beat.bubbles) {
    quack();
    spots.querySelector(".bubble")?.remove();
    spots.append(makeBubble(bubble, beat.bubbleLook));
    hush();
    await later(beat.quack ?? 650); // the quack first, then the words
    await say(bubble.text, beat.voice);
    if (bubble === beat.bubbles[0] && beat.sadAfter) showFrame(beat.sadAfter); // after the first insult, Ducki is sad
    await later(beat.gap ?? 500);
  }
  await later(beat.wait ?? 1500);
}

function tapBubbles(beat) {
  if (beat.auto) return autoBubbles(beat);
  return new Promise((resolve) => {
    let step = 0;
    let busy = false;
    const scene = document.querySelector(".scene");
    let arrow = null; // "arrow": {x, y} a yellow arrow pointing at who to tap
    if (beat.arrow) {
      arrow = document.createElement("div");
      arrow.className = "arrow";
      arrow.style.left = `${beat.arrow.x}%`;
      arrow.style.top = `${beat.arrow.y}%`;
      if (beat.arrow.size) arrow.style.width = `${beat.arrow.size}%`;
      arrow.hidden = true; // wait until the new frame has faded in ("delay" milliseconds)
      world.append(arrow);
      setTimeout(() => { if (step === 0 && arrow.isConnected) arrow.hidden = false; }, beat.arrow.delay ?? 1800);
    }
    const tap = async (e) => {
      if (e?.target?.closest?.(".back") || busy) return;
      wait.restart();
      const bubble = beat.bubbles[step++];
      const last = step === beat.bubbles.length;
      busy = last;
      quack();
      spots.querySelector(".bubble")?.remove();
      const el = makeBubble(bubble, beat.bubbleLook);
      if (arrow) arrow.hidden = true; // the arrow comes back when the line is said: "tap again"
      spots.append(el);
      hush();
      await new Promise((r) => setTimeout(r, 650)); // the quack first, then the words
      await say(bubble.text, beat.voice);
      if (arrow && !last && step === beat.bubbles.indexOf(bubble) + 1) arrow.hidden = false;
      if (last) {
        wait.stop();
        arrow?.remove();
        scene.removeEventListener("pointerdown", tap);
        // a tap now (the fourth) goes on at once, and the next scene knows it: Ducki flies right away
        const early = (e) => { if (e?.target?.closest?.(".back, .to-map, .skip-map")) return; clearTimeout(t); scene.removeEventListener("pointerdown", early); flyNow = true; resolve(); };
        const t = setTimeout(() => { scene.removeEventListener("pointerdown", early); resolve(); }, beat.wait ?? 1500);
        setTimeout(() => scene.addEventListener("pointerdown", early), 0);
      }
    };
    scene.addEventListener("pointerdown", tap);
    const wait = idle(beat, tap); // nobody gets stuck: quiet for a while, the next duck talks by itself
  });
}

// A picture drawn on a flat coloured background (like magenta), with that background cut away.
// The colour is read from the picture's corner, so it works even if it's not exactly #FF00FF.
const cutOuts = new Map();
function cutOut(src) {
  if (!cutOuts.has(src)) cutOuts.set(src, cutOutNow(src));
  return cutOuts.get(src);
}
async function cutOutNow(src) {
  const img = new Image();
  await new Promise((loaded, failed) => { img.onload = loaded; img.onerror = failed; img.src = src; });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512; // small enough to be quick, big enough to look sharp
  const ink = canvas.getContext("2d", { willReadFrequently: true });
  ink.drawImage(img, 0, 0, 512, 512);
  const pixels = ink.getImageData(0, 0, canvas.width, canvas.height);
  const p = pixels.data;
  const [r0, g0, b0] = [p[0], p[1], p[2]];
  for (let n = 0; n < p.length; n += 4) {
    const far = Math.abs(p[n] - r0) + Math.abs(p[n + 1] - g0) + Math.abs(p[n + 2] - b0);
    if (far < 70) p[n + 3] = 0;                                     // background: gone
    else if (far < 100) p[n + 3] = Math.round(((far - 70) / 30) * 255); // soft edge
  }
  // any magenta-ish pixels still touching the background (soft edges) go too, but only from the
  // outside in, so pink or purple colours inside the character stay
  const W = canvas.width, H = canvas.height;
  const pinkish = (n) => p[n] > 120 && p[n + 2] > 80 && p[n + 1] < 0.6 * Math.min(p[n], p[n + 2]);
  const seen = new Uint8Array(W * H);
  const todo = [];
  for (let i = 0; i < W * H; i++) if (p[i * 4 + 3] === 0) { seen[i] = 1; todo.push(i); }
  while (todo.length) {
    const i = todo.pop();
    const x = i % W, y = (i / W) | 0;
    for (const j of [x > 0 && i - 1, x < W - 1 && i + 1, y > 0 && i - W, y < H - 1 && i + W]) {
      if (j === false || seen[j]) continue;
      seen[j] = 1;
      if (pinkish(j * 4)) { p[j * 4 + 3] = 0; todo.push(j); }
    }
  }
  ink.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

// "fly": the scene's picture shows first (Ducki sad) for "sad" milliseconds. Then, at "fps"
// frames a second for "seconds", Ducki flies (flapping between the "flyer" pictures) along a
// curve from "from" past "via" to "to" (x, y, size in percent of the picture), while the
// background switches through the "watch" pictures (the others looking after him).
async function fly(beat) {
  // a tap (after the three ducks spoke, the fourth) makes him fly at once; no tap: he flies by himself
  const scene = document.querySelector(".scene");
  let tapped = flyNow, wake = null;
  flyNow = false;
  const go = (e) => { if (e?.target?.closest?.(".back, .to-map, .skip-map")) return; tapped = true; wake?.(); };
  scene.addEventListener("pointerdown", go);
  const flyer = await Promise.all(beat.flyer.map(cutOut));
  for (const w of beat.watch) new Image().src = w;
  if (!tapped) await new Promise((r) => { wake = r; setTimeout(r, beat.sad ?? 1500); });
  scene.removeEventListener("pointerdown", go);
  if (calm.matches) { backdrop.src = beat.watch.at(-1); return new Promise((r) => setTimeout(r, beat.wait ?? 1500)); }
  // every flying picture is ready (decoded) before Ducki takes off, and the background without him
  // only shows once the flying Ducki is on the screen, so he never blinks out and back
  const bird = document.createElement("div");
  bird.className = "flyer";
  const wings = await Promise.all(flyer.map(async (src) => {
    const img = new Image();
    img.src = src;
    img.alt = "";
    await img.decode().catch(() => {});
    img.style.visibility = "hidden";
    bird.append(img);
    return img;
  }));
  await Promise.all(beat.watch.map((w) => new Promise((ok) => { const i = new Image(); i.onload = i.onerror = ok; i.src = w; })));
  world.append(bird);
  const frames = Math.round((beat.fps ?? 24) * (beat.seconds ?? 1.5));
  const { from, via, to } = beat;
  return new Promise((resolve) => {
    let n = 0;
    const tick = () => {
      const t = n / (frames - 1);
      const p = (1 - Math.cos(Math.PI * t)) / 2; // soft: starts slowly, glides, slows at the end
      const curve = (a, b, c) => (1 - p) ** 2 * a + 2 * (1 - p) * p * b + p ** 2 * c; // a soft curve
      const bob = Math.sin((n / (beat.fps ?? 24)) * Math.PI * 2 * 1.2) * 1.2 * Math.sin(Math.PI * t); // a gentle up and down
      const beatNow = Math.floor(n / (beat.flap ?? 5)) % wings.length; // a wing beat every "flap" frames
      wings.forEach((img, k) => { img.style.visibility = k === beatNow ? "visible" : "hidden"; });
      bird.style.left = `${curve(from.x, via.x, to.x)}%`;
      bird.style.top = `${curve(from.y, via.y, to.y) + bob}%`;
      bird.style.width = `${from.size + (to.size - from.size) * p}%`; // the same size at take-off, smaller as he flies away
      const w = Math.min(beat.watch.length - 1, Math.floor(t * beat.watch.length));
      showFrame(beat.watch[w]);
      if (++n === frames) {
        clearInterval(timer);
        bird.remove();
        setTimeout(resolve, beat.wait ?? 1500);
      }
    };
    tick();
    const timer = setInterval(tick, 1000 / (beat.fps ?? 24));
  });
}

// "pan": the camera moves up from the scene's picture to the "sky" picture above it, over "pan"
// seconds, while Ducki (the same flapping "flyer" pictures as the "fly" beat before) rises past
// the treetops from "from" via "via" to "to". Then he flies on in the sky for "seconds", to "end".
// x, y are percent of the picture; negative y is up in the sky picture. "skySay" is said by the
// narrator as soon as Ducki is up in the sky.
const SKY_OVERLAP = 0.2; // the sky picture overlaps the top of the forest a little, fading in
async function panUp(beat) {
  if (beat.rise) return riseCamera(beat);
  const flyBeat = story.beats.find((b) => b.kind === "fly");
  const flyer = await Promise.all((beat.flyer || flyBeat.flyer).map(cutOut));
  const sky = document.createElement("img");
  sky.className = "sky";
  sky.alt = "";
  await new Promise((r) => { sky.onload = sky.onerror = r; sky.src = beat.sky; });
  world.append(sky);
  const rise = 100 * (1 - SKY_OVERLAP); // how far up the camera moves, in percent of the picture
  if (calm.matches) { world.style.translate = `-50% calc(-50% + ${rise}%)`; return new Promise((r) => setTimeout(r, beat.wait ?? 1000)); }
  const bird = document.createElement("img");
  bird.className = "flyer";
  bird.alt = "";
  bird.style.width = `${beat.size ?? 8}%`;
  world.append(bird);
  const fps = beat.fps ?? 24;
  const panFrames = Math.round(fps * (beat.pan ?? 2.5));
  const skyFrames = Math.round(fps * (beat.seconds ?? 1.5));
  const { from, via, to, end } = beat;
  let spoken = Promise.resolve();
  return new Promise((resolve) => {
    let n = 0;
    const tick = () => {
      let x, y;
      if (n === panFrames) spoken = say(beat.skySay); // Ducki is up in the sky: the narrator speaks
      if (n < panFrames) { // the camera rises, Ducki climbs past the treetops
        const t = n / (panFrames - 1);
        const p = (1 - Math.cos(Math.PI * t)) / 2;
        world.style.translate = `-50% calc(-50% + ${rise * p}%)`;
        x = (1 - p) ** 2 * from.x + 2 * (1 - p) * p * via.x + p ** 2 * to.x;
        y = (1 - p) ** 2 * from.y + 2 * (1 - p) * p * via.y + p ** 2 * to.y;
      } else { // the camera stays, Ducki flies on in the sky
        const t = (n - panFrames) / Math.max(1, skyFrames - 1);
        x = to.x + (end.x - to.x) * t;
        y = to.y + (end.y - to.y) * t;
      }
      y += Math.sin((n / fps) * Math.PI * 2 * 1.2) * 1.2; // the same gentle up and down
      bird.src = flyer[Math.floor(n / (beat.flap ?? 5)) % flyer.length];
      bird.style.left = `${x}%`;
      bird.style.top = `${y}%`;
      if (++n === panFrames + skyFrames) {
        clearInterval(timer);
        spoken.then(() => setTimeout(resolve, beat.wait ?? 1000)); // let the narrator finish
      }
    };
    tick();
    const timer = setInterval(tick, 1000 / fps);
  });
}

// "rise": a camera move up past the trees, in layers (the far ones move slower, the near ones
// faster), like a film: the forest slides down, the treetops rush down past Ducki, the open sky
// comes in. Ducki climbs into the middle and then flies off to the right.
async function riseCamera(beat) {
  const r = beat.rise;
  if (r.tall) return riseTall(beat);
  const flyBeat = story.beats.find((b) => b.kind === "fly");
  // a tap makes him fly at once (also a tap right after the last duck spoke); no tap: after "sad"
  const scene = document.querySelector(".scene");
  let tapped = flyNow, wake = null;
  flyNow = false;
  const go = (e) => { if (e?.target?.closest?.(".back, .to-map")) return; tapped = true; wake?.(); };
  scene.addEventListener("pointerdown", go);
  const [flyer, near] = await Promise.all([Promise.all((beat.flyer || flyBeat.flyer).map(cutOut)), cutOut(r.near)]);
  const box = document.createElement("div");
  box.className = "sky rise";
  const layer = (src, cls) => { const i = new Image(); i.src = src; i.alt = ""; i.className = cls; box.append(i); return i; };
  const open = layer(r.open, "r-open");          // the high sky, far away, barely moves
  const far = layer(beat.sky, "r-far");          // the sky with the far treeline at its bottom
  const forest = layer(r.forest, "r-forest");    // the forest, the ducks, Ducki's place empty
  const crowns = layer(near, "r-near");          // big treetops, close, rush past
  const mist = document.createElement("div"); mist.className = "r-mist"; box.append(mist);
  const bird = document.createElement("img"); bird.className = "r-bird"; bird.alt = ""; box.append(bird);
  await Promise.all([open, far, forest, crowns].map(loaded));
  await Promise.all(flyer.map((src) => { const i = new Image(); i.src = src; return loaded(i); }));
  if (!tapped) await new Promise((res) => { wake = res; setTimeout(res, beat.sad ?? 1200); });
  scene.removeEventListener("pointerdown", go);
  const fps = beat.fps ?? 24, sec = (k) => Math.round(fps * k);
  const T1 = sec(r.takeoff ?? 1.2), T2 = sec(r.seconds ?? 3.2), T3 = sec(r.hold ?? 0.5), T4 = sec(r.away ?? 1.4);
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2); // slow start, glide, soft stop
  const soft = (t) => (1 - Math.cos(Math.PI * t)) / 2;
  const start = r.from, mid = r.mid;
  const camera = (p) => {
    forest.style.translate = `0 ${p * 110}%`;        // the near forest goes down and away
    crowns.style.translate = `0 ${-95 + p * 210}%`;  // the treetops come from above and rush past
    far.style.translate = `0 ${-45 + p * 45}%`;      // the far trees come down slowly into place
    open.style.translate = `0 ${-8 + p * 8}%`;       // the high sky hardly moves
    mist.style.opacity = String(Math.sin(Math.PI * p) * 0.6);
  };
  camera(0);
  const place = (n, x, y, size, tilt) => {
    y += Math.sin((n / fps) * Math.PI * 2 * 1.2) * 1.1;
    Object.assign(bird.style, { left: `${x}%`, top: `${y}%`, width: `${size}%`, rotate: `${tilt}deg` });
    bird.src = flyer[Math.floor(n / (beat.flap ?? 5)) % flyer.length];
  };
  place(0, start.x, start.y, start.size, 0);
  world.append(box); // the same frame: Ducki leaves the picture and is the flying Ducki now
  await new Promise((resolve) => {
    let n = 0;
    const timer = setInterval(() => {
      n++;
      if (n <= T1) { // 1. he takes off from the grass and flies up, the camera still
        const p = soft(n / T1);
        place(n, start.x + (mid.x - start.x) * p, start.y + (mid.y - start.y) * p - Math.sin(Math.PI * p) * 4, start.size + (mid.size - start.size) * p, -10 * Math.sin(Math.PI * p));
      } else if (n <= T1 + T2) { // 2. the camera follows him up past the trees
        const p = ease((n - T1) / T2);
        camera(p);
        place(n, mid.x + Math.sin(p * Math.PI) * 3, mid.y - 4 * p, mid.size - 2 * p, -6);
      } else if (n <= T1 + T2 + T3) { // 3. above the trees: the camera stops
        place(n, mid.x, mid.y - 4, mid.size - 2, -4);
      } else { // 4. and he flies away, out of the picture to the right
        const q = (n - T1 - T2 - T3) / T4;
        place(n, mid.x + (122 - mid.x) * q * q, mid.y - 4 - 16 * q, mid.size - 2 - 3 * q, -8);
        if (q >= 1) { clearInterval(timer); bird.remove(); resolve(); }
      }
    }, 1000 / fps);
  });
  if (beat.skySay) await say(beat.skySay);
  await later(beat.wait ?? 200);
}

// The camera goes up one tall painted background ("rise.tall"): the forest floor, the trunks,
// the treetops, the sky. The scene's own picture (the ducks looking up) sits at the bottom and
// softly melts into it; the open sky ("rise.open") sits on top. Ducki takes off, the camera
// rises with him, stops in the sky, and he flies out of the picture to the right.
async function riseTall(beat) {
  const r = beat.rise;
  const flyBeat = story.beats.find((b) => b.kind === "fly");
  const scene = document.querySelector(".scene");
  let tapped = flyNow, wake = null;
  flyNow = false;
  const go = (e) => { if (e?.target?.closest?.(".back, .to-map")) return; tapped = true; wake?.(); };
  scene.addEventListener("pointerdown", go);
  const flyer = await Promise.all((beat.flyer || flyBeat.flyer).map(cutOut));
  const W = world.clientWidth, H = world.clientHeight;
  const strip = document.createElement("div");
  strip.className = "rise-strip";
  const pic = (src, cls) => { const i = new Image(); i.src = src; i.alt = ""; i.className = cls; strip.append(i); return i; };
  const open = pic(r.open, "rs-open"), tall = pic(r.tall, "rs-tall"), floor = pic(r.forest, "rs-floor");
  await Promise.all([open, tall, floor].map(loaded));
  await Promise.all(flyer.map((src) => { const i = new Image(); i.src = src; return loaded(i); }));
  const tallH = W * (tall.naturalHeight / tall.naturalWidth), overlap = 0.45 * H;
  const total = H - overlap + tallH; // the sky on top, then the tall forest
  Object.assign(strip.style, { height: `${total}px` });
  Object.assign(open.style, { top: "0px", height: `${H}px` });
  Object.assign(tall.style, { top: `${H - overlap}px`, height: `${tallH}px` });
  Object.assign(floor.style, { top: `${total - H}px`, height: `${H}px` });
  const bird = document.createElement("img"); bird.className = "r-bird"; bird.alt = "";
  const box = document.createElement("div"); box.className = "sky rise"; box.append(strip, bird);
  const bottom = -(total - H), top = -0.08 * H; // camera: from the forest floor up to the sky
  strip.style.translate = `0 ${bottom}px`;
  if (!tapped) await new Promise((res) => { wake = res; setTimeout(res, beat.sad ?? 1200); });
  scene.removeEventListener("pointerdown", go);
  const fps = beat.fps ?? 24, sec = (k) => Math.round(fps * k);
  const T1 = sec(r.takeoff ?? 1), T2 = sec(r.seconds ?? 4), T3 = sec(r.hold ?? 0.5), T4 = sec(r.away ?? 1.4);
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), soft = (t) => (1 - Math.cos(Math.PI * t)) / 2;
  const start = r.from, mid = r.mid;
  const place = (n, x, y, size, tilt) => {
    y += Math.sin((n / fps) * Math.PI * 2 * 1.2) * 1.1;
    Object.assign(bird.style, { left: `${x}%`, top: `${y}%`, width: `${size}%`, rotate: `${tilt}deg` });
    bird.src = flyer[Math.floor(n / (beat.flap ?? 5)) % flyer.length];
  };
  place(0, start.x, start.y, start.size, 0);
  world.append(box);
  await new Promise((resolve) => {
    let n = 0;
    const timer = setInterval(() => {
      n++;
      if (n <= T1) { // he takes off and flies up into the middle of the screen
        const p = soft(n / T1);
        place(n, start.x + (mid.x - start.x) * p, start.y + (mid.y - start.y) * p, start.size + (mid.size - start.size) * p, -10 * Math.sin(Math.PI * p));
      } else if (n <= T1 + T2) { // the camera rises with him: the trunks, the treetops, the sky
        const p = ease((n - T1) / T2);
        strip.style.translate = `0 ${bottom + (top - bottom) * p}px`;
        place(n, mid.x + Math.sin(p * Math.PI * 2) * 2, mid.y, mid.size, -6);
      } else if (n <= T1 + T2 + T3) { // in the sky the camera stops
        place(n, mid.x, mid.y, mid.size, -4);
      } else { // and he flies out of the picture to the right
        const q = (n - T1 - T2 - T3) / T4;
        place(n, mid.x + (122 - mid.x) * q * q, mid.y - 14 * q, mid.size - 3 * q, -8);
        if (q >= 1) { clearInterval(timer); bird.remove(); resolve(); }
      }
    }, 1000 / fps);
  });
  if (beat.skySay) await say(beat.skySay);
  await later(beat.wait ?? 200);
}

// "grow": a time-lapse in the sky. Ducki flies from "from" to "to" (x, y, size in percent of the
// picture) for "seconds", and grows up: each of the "stages" (a pair of flapping pictures) fades
// softly into the next, ending with the last one (the swan), which stays.
// Happy, uplifting music for the time-lapse (story.json "music": "uplift"), made in the browser:
// warm chords that rise (C, G, A minor, F, G, C), soft bells climbing up, and a little echo.
function uplift(seconds = 5) {
  sound ||= new AudioContext();
  const now = sound.currentTime + 0.05;
  const hz = (m) => 440 * 2 ** ((m - 69) / 12); // a MIDI note number to a pitch
  const out = sound.createGain();
  out.gain.setValueAtTime(0.0001, now);
  out.gain.exponentialRampToValueAtTime(0.8, now + 0.4);
  out.gain.setValueAtTime(0.8, now + seconds - 0.9);
  out.gain.exponentialRampToValueAtTime(0.0001, now + seconds + 0.6);
  const echo = sound.createDelay();
  echo.delayTime.value = 0.24;
  const back = sound.createGain();
  back.gain.value = 0.35;
  const wet = sound.createGain();
  wet.gain.value = 0.3;
  out.connect(sound.destination);
  out.connect(echo).connect(back).connect(echo);
  echo.connect(wet).connect(sound.destination);
  const note = (m, at, length, level, type = "triangle") => {
    for (const detune of [-6, 6]) { // two slightly apart: a warm, wide sound
      const tone = sound.createOscillator();
      const gain = sound.createGain();
      tone.type = type;
      tone.frequency.value = hz(m);
      tone.detune.value = detune;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(level, at + Math.min(0.25, length / 3));
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      tone.connect(gain).connect(out);
      tone.start(at);
      tone.stop(at + length + 0.05);
    }
  };
  const bell = (m, at, level = 0.09) => {
    note(m, at, 1.2, level, "sine");
    note(m + 12, at, 0.6, level * 0.3, "sine"); // a bright ring on top
  };
  const chords = [[48, 55, 64, 67], [43, 55, 62, 71], [45, 57, 64, 69], [41, 53, 60, 69], [43, 55, 62, 67], [48, 55, 64, 72]];
  const step = seconds / chords.length;
  chords.forEach((chord, k) => {
    const at = now + k * step;
    chord.forEach((m) => note(m, at, step * 1.15, 0.035)); // the warm chord
    note(chord[0] - 12, at, step * 1.1, 0.05);             // and a soft low note under it
    [0, 1, 2, 3].forEach((j) => bell(chord[j] + 12, at + (j * step) / 4, 0.05)); // bells climbing up
  });
  // the tune: rising, hopeful, ending high
  const tune = [64, 67, 72, 71, 72, 74, 76, 79, 81, 79, 84];
  tune.forEach((m, k) => bell(m + 12, now + (k * (seconds - 0.8)) / tune.length, k === tune.length - 1 ? 0.14 : 0.1));
}

async function grow(beat) {
  if (beat.music === "uplift") uplift(beat.seconds ?? 5); // happy music while Ducki grows up
  const stages = await Promise.all(beat.stages.map((pair) => Promise.all(pair.map(cutOut))));
  world.querySelectorAll(".flyer").forEach((el) => el.remove()); // the Ducki from the sky beat
  const bird = document.createElement("div");
  bird.className = "flyer";
  const imgs = stages.map(() => {
    const img = document.createElement("img");
    img.alt = "";
    bird.append(img);
    return img;
  });
  world.append(bird);
  const fps = beat.fps ?? 24;
  const frames = Math.round(fps * (beat.seconds ?? 5));
  const { from, to } = beat;
  const last = stages.length - 1;
  return new Promise((resolve) => {
    let n = 0;
    const tick = () => {
      const t = n / (frames - 1);
      const p = (1 - Math.cos(Math.PI * t)) / 2;
      const bob = Math.sin((n / fps) * Math.PI * 2 * 1.2) * 1.2;
      bird.style.left = `${from.x + (to.x - from.x) * p}%`;
      bird.style.top = `${from.y + (to.y - from.y) * p + bob}%`;
      bird.style.width = `${from.size + (to.size - from.size) * p}%`;
      // which stage: each one holds, then fades into the next; the swan holds at the end
      const u = Math.min(1, t / 0.85) * last;
      const i = Math.min(last, Math.floor(u));
      const fade = i === last ? 0 : Math.min(1, Math.max(0, (u - i - 0.5) / 0.5));
      const flap = Math.floor(n / (beat.flap ?? 5)) % 2;
      imgs.forEach((img, k) => {
        img.style.opacity = k === i ? 1 - fade : k === i + 1 ? fade : 0;
        const src = stages[k][flap % stages[k].length];
        if (img.src !== src) img.src = src;
      });
      if (++n === frames) {
        clearInterval(timer);
        setTimeout(resolve, beat.wait ?? 600);
      }
    };
    tick();
    const timer = setInterval(tick, 1000 / fps);
  });
}

// "growDrag": a new picture of the open sky. Little Ducki hovers on the left, in the middle. The
// child drags him to the right, taps, or holds the right arrow key: he flies along a soft wavy
// path to the right and grows up on the way (the "stages" fade into each other), into a swan.
async function growDrag(beat) {
  const stages = await Promise.all(beat.stages.map((pair) => Promise.all(pair.map(cutOut))));
  world.querySelectorAll(".flyer").forEach((el) => el.remove());
  const bird = document.createElement("div");
  bird.className = "flyer";
  const imgs = stages.map(() => { const img = document.createElement("img"); img.alt = ""; bird.append(img); return img; });
  world.append(bird);
  const { from, to } = beat;
  const fps = beat.fps ?? 24, last = stages.length - 1;
  let p = 0, target = 0, keys = 0, dragging = false, auto = false, music = false, n = 0;
  const scene = document.querySelector(".scene");
  const moved = () => {
    wait.restart();
    if (!music && beat.music === "uplift") { music = true; uplift(beat.musicSeconds ?? 6); }
  };
  const toPct = (e) => { const r = world.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100]; };
  const here = () => ({ x: from.x + (to.x - from.x) * p, size: from.size + (to.size - from.size) * p });
  const down = (e) => {
    if (e.target.closest(".back, .to-map")) return;
    e.preventDefault(); // a mouse drag must not select or pick up the picture (the blue box)
    const [x] = toPct(e);
    const b = here();
    moved();
    if (Math.abs(x - b.x) < b.size * 0.8) { dragging = true; scene.classList.add("grabbing"); try { scene.setPointerCapture(e.pointerId); } catch {} }
    else target = Math.min(1, target + (beat.tapStep ?? 0.14)); // a tap anywhere: a little further
  };
  const move = (e) => {
    const [x] = toPct(e);
    if (!dragging) { const b = here(); scene.classList.toggle("grab", Math.abs(x - b.x) < b.size * 0.8); return; } // a hand over Ducki
    target = Math.min(1, Math.max(target, (x - from.x) / (to.x - from.x))); // only forward, to the right
    moved();
  };
  const up = () => { dragging = false; scene.classList.remove("grabbing"); };
  const keyDown = (e) => { if (e.key === "ArrowRight") { keys = 1; moved(); } };
  const keyUp = (e) => { if (e.key === "ArrowRight") keys = 0; };
  scene.addEventListener("pointerdown", down);
  scene.addEventListener("pointermove", move);
  scene.addEventListener("pointerup", up);
  addEventListener("keydown", keyDown);
  addEventListener("keyup", keyUp);
  const wait = idle(beat, () => { auto = true; moved(); }); // nobody moves him: he flies by himself
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      n++;
      if (keys || auto) target = Math.min(1, target + (auto ? 0.006 : 0.012));
      p += (target - p) * 0.12; // smooth: he glides after the finger
      if (target >= 1 && p > 0.985) p = 1;
      const bob = Math.sin((n / fps) * Math.PI * 2 * 1.2) * 1.2;
      const x = from.x + (to.x - from.x) * p;
      const y = from.y + (to.y - from.y) * p - Math.sin(p * Math.PI * 2) * (beat.wave ?? 7) + bob; // a soft wavy path
      const size = from.size + (to.size - from.size) * p;
      Object.assign(bird.style, { left: `${x}%`, top: `${y}%`, width: `${size}%` });
      // which stage: each one holds, then fades into the next; the swan at the end
      const u = Math.min(1, p / 0.9) * last;
      const i = Math.min(last, Math.floor(u));
      const fade = i === last ? 0 : Math.min(1, Math.max(0, (u - i - 0.5) / 0.5));
      const flap = Math.floor(n / (beat.flap ?? 5)) % 2;
      imgs.forEach((img, k) => {
        img.style.opacity = k === i ? 1 - fade : k === i + 1 ? fade : 0;
        const src = stages[k][flap % stages[k].length];
        if (img.src !== src) img.src = src;
      });
      if (p >= 1) { clearInterval(timer); resolve(); }
    }, 1000 / fps);
  });
  wait.stop();
  scene.removeEventListener("pointerdown", down);
  scene.removeEventListener("pointermove", move);
  scene.removeEventListener("pointerup", up);
  scene.classList.remove("grab", "grabbing");
  removeEventListener("keydown", keyDown);
  removeEventListener("keyup", keyUp);
  // grown up: the swan flies on, off the screen to the right
  const x0 = to.x, y0 = to.y;
  for (let k = 1; k <= 30; k++) {
    n++;
    const t = k / 30;
    bird.style.left = `${x0 + (125 - x0) * t * t}%`;
    bird.style.top = `${y0 - 10 * t + Math.sin((n / fps) * Math.PI * 2 * 1.2) * 1.2}%`;
    const flap = Math.floor(n / (beat.flap ?? 5)) % 2;
    imgs[last].src = stages[last][flap % stages[last].length];
    await later(1000 / fps);
  }
  bird.remove();
  await later(beat.wait ?? 300);
}

// "street": a city street in one-point perspective ("vp": the vanishing point). Cars drive in
// their "lanes" (x at the bottom of the picture) from the bottom of the screen away to the horizon,
// getting smaller, always on the road; nobody stops at the crosswalk. The pigeon stands on the
// sidewalk by the crosswalk ("pigeonAt").
async function street(beat) {
  await later(beat.carsAfter ?? 1300); // the cars come only once the new picture is fully in
  const [car, pigeonPic] = await Promise.all([cutOut(beat.car), cutOut(beat.pigeon)]);
  const vp = beat.vp, lanes = beat.lanes, carSize = beat.carSize ?? 22;
  const pigeon = await actor(beat.pigeon, beat.pigeonAt, "pigeon");
  const cars = [];
  const hues = beat.carHues || [0];
  let k = 0;
  const addCar = (z) => {
    const el = document.createElement("img");
    el.className = "actor car-back";
    el.src = car;
    el.alt = "";
    el.style.filter = `hue-rotate(${hues[k % hues.length]}deg) saturate(0.85)`;
    world.append(el);
    cars.push({ el, z, lane: lanes[Math.floor(Math.random() * lanes.length)] });
    k++;
  };
  for (const z of beat.prefill || [0.6, 2, 4.5, 9]) addCar(z); // some are already on their way
  const fps = 24;
  let n = 0, next = 0;
  const timer = setInterval(() => {
    n++;
    if (n >= next) { addCar(14); next = n + Math.round(fps * (beat.every ?? 1.6) * (0.7 + Math.random() * 0.6)); }
    for (const c of cars) {
      c.z -= (beat.speed ?? 0.035) * (1 + c.z) * 0.6; // from the horizon toward us, faster as they come near
      const s = 1 / (1 + c.z); // 1 at the bottom of the picture, smaller and smaller toward the horizon
      Object.assign(c.el.style, {
        left: `${vp.x + (c.lane - vp.x) * s}%`,
        top: `${vp.y + (100 - vp.y) * s}%`,
        width: `${carSize * s}%`,
        zIndex: String(Math.round(100 * s)),
        opacity: String(Math.min(1, (s - 0.06) / 0.05)),
      });
    }
    for (let j = cars.length - 1; j >= 0; j--) if (cars[j].z < -0.2) { cars[j].el.remove(); cars.splice(j, 1); }
    pigeon.style.translate = `-50% calc(-50% + ${Math.sin(n / 9) * 0.25}vh)`; // a little worried bob
  }, 1000 / fps);
  // the swan flies in from the top right and lands beside the pigeon ("swanFrom" -> "swanAt")
  await later(beat.before ?? 1500);
  const [wingsA, wingsB, stand] = await Promise.all([...beat.flyer.map(cutOut), cutOut(beat.stand)]);
  const swan = await actor(beat.flyer[0], beat.swanFrom, "swan-in");
  swan.style.transform = "scaleX(-1)"; // facing left, toward the pigeon
  const from = beat.swanFrom, to = beat.swanAt, F = Math.round(fps * (beat.flySeconds ?? 2.5));
  for (let f = 1; f <= F; f++) {
    const t = f / F, p = 1 - (1 - t) ** 2.2; // fast at first, gliding softly down to land
    swan.src = Math.floor(f / 5) % 2 ? wingsB : wingsA;
    placeActor(swan, { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p - Math.sin(Math.PI * p) * 5, size: from.size + (to.size - from.size) * p });
    await later(1000 / fps);
  }
  swan.src = stand;
  placeActor(swan, to);
  if (beat.swanFaceRight) swan.style.transform = ""; // landed on her left: facing right, toward her
  coo();
  // the pigeon asks for help, and after a few seconds the next screen opens
  spots.append(makeBubble(beat.bubble, beat.bubbleLook));
  await later(500);
  await say(beat.bubble.text, beat.voice);
  if (beat.confetti) confetti({ x: to.x, y: to.y }, 3);
  await later(beat.wait ?? 3000);
  clearInterval(timer);
}

// "crossing": the same street from directly above. The cars drive down the road from the top of
// the screen to the bottom, nobody stops; the pigeon waits on the sidewalk by the big crosswalk
// ("zebra" {x0, x1, y0, y1}, drawn here, percent of the picture), wanting to cross.
async function crossing(beat) {
  await later(beat.carsAfter ?? 1300); // the cars come only once the new picture is fully in
  const [car, wings, walk] = await Promise.all([cutOut(beat.car), cutOut(beat.wings), cutOut(beat.pigeon)]);
  const z = beat.zebra;
  const zebra = document.createElement("div");
  zebra.className = "zebra";
  Object.assign(zebra.style, { left: `${z.x0}%`, width: `${z.x1 - z.x0}%`, top: `${z.y0}%`, height: `${z.y1 - z.y0}%` });
  world.append(zebra);
  const pigeon = await actor(beat.pigeon, beat.pigeonAt, "pigeon");
  // the swan, wings spread, a little above the crosswalk: it blocks one lane at a time
  const sw = beat.swan, lanes = beat.lanes, half = (lanes[1] - lanes[0]) / 2;
  let swanX = lanes[1], aim = swanX, dir = 0;
  const swan = await actor(beat.wings, { x: swanX, y: sw.y, size: sw.size }, "swan-block");
  // the arrows: on the keyboard, and two buttons on the screen for fingers
  const steer = document.createElement("div");
  steer.className = "steer";
  steer.innerHTML = `<button type="button" class="left" aria-label="Left"></button><button type="button" class="right" aria-label="Right"></button>`;
  document.querySelector(".scene").append(steer);
  const wait = idle(beat, () => {});
  const hold = (d) => (e) => { e.preventDefault(); dir = d; wait.restart(); };
  for (const [b, d] of [[steer.querySelector(".left"), -1], [steer.querySelector(".right"), 1]]) {
    b.addEventListener("pointerdown", hold(d));
    for (const t of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(t, () => { dir = 0; });
  }
  const keyDown = (e) => { if (e.key === "ArrowLeft") { dir = -1; wait.restart(); } if (e.key === "ArrowRight") { dir = 1; wait.restart(); } };
  const keyUp = (e) => { if ((e.key === "ArrowLeft" && dir < 0) || (e.key === "ArrowRight" && dir > 0)) dir = 0; };
  addEventListener("keydown", keyDown);
  addEventListener("keyup", keyUp);
  // the cars: one at a time in each lane, coming down the road
  const H = () => world.clientHeight, W = () => world.clientWidth;
  const front = () => (beat.carSize * W() / H()) * 0.36; // from the middle of the car to its front bumper
  const stopAt = sw.y - (sw.size * W() / H()) * 0.32; // the cars stop just before the swan's wings
  const hues = beat.carHues || [0];
  let k = 0, stopped = 0, done = false;
  const fps = 24;
  // when a lane's next car comes: a random wait, between "waitMin" and "waitMax" seconds
  const pause = () => Math.round(fps * ((beat.waitMin ?? 0.6) + Math.random() * ((beat.waitMax ?? 2.2) - (beat.waitMin ?? 0.6))));
  const lane = lanes.map((x, i) => ({ x, cars: [], wait: pause() + i * fps * 0.5 }));
  const space = beat.carSpace ?? 4; // the gap kept between two cars in a lane (percent of the picture)
  const apart = Math.round(fps * (beat.apart ?? 0.8)); // never two cars starting together: at least this far apart
  let lastStart = -apart, tick = 0;
  const goal = beat.goal ?? 10;
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      tick++;
      swanX = Math.min(lanes[1] + half * 0.3, Math.max(lanes[0] - half * 0.3, swanX + dir * (beat.swanSpeed ?? 0.7)));
      placeActor(swan, { x: swanX, y: sw.y, size: sw.size });
      const blocked = lanes.map((x) => Math.abs(swanX - x) < half * 0.8); // the swan covers one lane only
      for (const [i, L] of lane.entries()) {
        // a new car at the top of the road: after a random wait, if there is room, and never
        // at the same moment as one in the other lane
        if (!done && --L.wait <= 0) {
          const last = L.cars[L.cars.length - 1];
          const room = !last || last.y > -12 + 2 * front() + space;
          if (!room || tick - lastStart < apart) L.wait = Math.round(fps * (0.3 + Math.random() * 0.7));
          else {
            const el = document.createElement("img");
            el.className = "actor car-top";
            el.src = car;
            el.alt = "";
            el.style.filter = `hue-rotate(${hues[k++ % hues.length]}deg) saturate(0.85)`;
            world.append(el);
            L.cars.push({ el, y: -12, state: "go", t: 0 });
            lastStart = tick;
            L.wait = pause();
          }
        }
        for (const [j, c] of L.cars.entries()) {
          if (c.state === "go") {
            let next = c.y + (beat.speed ?? 0.8);
            const ahead = L.cars[j - 1];
            if (ahead && !ahead.fading) next = Math.min(next, ahead.y - 2 * front() - space); // wait behind the car ahead
            if (blocked[i] && c.y + front() <= stopAt && next + front() >= stopAt) { // it reaches the swan: stop!
              c.y = stopAt - front();
              c.state = "stop";
              honk();
              stopped = Math.min(goal, stopped + 1);
              swan.classList.remove("happy"); void swan.offsetWidth; swan.classList.add("happy");
              tally.textContent = `${stopped} / ${goal}`;
            } else c.y = Math.max(c.y, next);
            if (c.y > 115) c.gone = true;
          } else if (++c.t === (beat.stopFor ?? 10)) { // stopped for a moment, then it fades away
            c.fading = true;
            c.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: "forwards" });
          } else if (c.t > (beat.stopFor ?? 10) + 10) c.gone = true;
          if (!c.gone) placeActor(c.el, { x: L.x, y: c.y, size: beat.carSize });
        }
        for (const c of L.cars) if (c.gone) c.el.remove();
        L.cars = L.cars.filter((c) => !c.gone);
      }
      pigeon.style.rotate = `${Math.sin(Date.now() / 250) * 6}deg`;
      if (stopped >= goal && !done) { done = true; }
      if (done && lane.every((L) => !L.cars.length)) { clearInterval(timer); resolve(); }
    }, 1000 / fps);
    const tally = document.createElement("p");
    tally.className = "tally";
    tally.textContent = `0 / ${goal}`;
    document.querySelector(".scene").append(tally);
    crossing.tally = tally;
  });
  wait.stop();
  removeEventListener("keydown", keyDown);
  removeEventListener("keyup", keyUp);
  steer.remove();
  crossing.tally?.remove();
  // the road is safe: the pigeon walks across the crosswalk
  tink();
  pigeon.style.rotate = "-90deg"; // facing left, the way she walks
  const from = beat.pigeonAt, toX = beat.pigeonTo ?? 39, y = (z.y0 + z.y1) / 2;
  for (let n = 1; n <= 72; n++) {
    const t = n / 72;
    placeActor(pigeon, { x: from.x + (toX - from.x) * t, y: from.y + (y - from.y) * Math.sin(Math.PI * t) * 0.5, size: from.size });
    pigeon.style.translate = `-50% calc(-50% + ${Math.abs(Math.sin(n / 3)) * -0.4}vh)`; // little hops
    await later(1000 / fps);
  }
  pigeon.style.translate = "";
  coo();
  confetti({ x: toX, y: from.y }, 3);
  await say(beat.cheer);
  await later(beat.wait ?? 1500);
}

// "map": round picture buttons on a map ("spots": [{x, y, size, picture, say, goto?}]). Tapping one
// bounces it, says its line, and goes to its "goto" scene (or the next one).
// The animals the swan has already helped: back on the map they get a green check mark.
// They are remembered while the game is open (also through "back to the map"); a new game starts empty.
const coming = new URLSearchParams(location.search);
const helped = new Set(coming.has("beat") ? JSON.parse(sessionStorage.getItem("helped") || "[]") : []);
const keepHelped = () => sessionStorage.setItem("helped", JSON.stringify([...helped]));
helped.add = function (v) { Set.prototype.add.call(this, v); keepHelped(); return this; };
helped.clear = function () { Set.prototype.clear.call(this); keepHelped(); };
keepHelped();

// The yellow "back to the map" arrow, in every animal's game (every scene after the map).
const toMap = document.createElement("button");
toMap.type = "button";
toMap.className = "to-map";
toMap.hidden = true;
toMap.setAttribute("aria-label", "Back to the map");
toMap.addEventListener("click", () => { hush(); location.search = `?beat=${story.opening || "map"}&go=1`; });
document.querySelector(".scene").append(toMap);

function mapPick(beat) {
  return new Promise(async (resolve) => {
    if (helped.size && !beat.spots.every((p) => helped.has(p.id))) say(beat.again); // back on the map after helping someone
    // "cutout": the animal alone (its magenta background cut away), with an outline, no circle
    const pics = await Promise.all(beat.spots.map((s) => (s.cutout ? cutOut(s.picture) : s.picture)));
    // every animal helped: a new map ("finale.map") with only the swans' island on it, open
    const allDone = beat.finale?.map && beat.spots.every((p) => helped.has(p.id));
    const buttons = (allDone ? [] : beat.spots).map((s, n) => {
      const el = spot(s, `place${s.cutout ? " cutout" : ""}`);
      el.innerHTML = `<img src="${pics[n]}" alt="" draggable="false">`;
      if (s.zoom) el.firstChild.style.scale = s.zoom; // "zoom": fill the circle when the drawing is smaller
      el.setAttribute("aria-label", s.say || s.id);
      // a friend the swan has already helped gets a check mark, in full colour: still open to play again
      if (helped.has(s.id)) el.classList.add("done");
      el.addEventListener("click", () => pick(s, el)); // and still open: the child can play it again
      return el;
    });
    // The swans' island ("finale"): always on the map, but locked (half see-through, a padlock)
    // until every animal is helped. Then it opens and glows: the swan can fly home at last.
    if (beat.finale && (allDone || !beat.finale.map)) {
      const fin = beat.finale;
      const open = beat.spots.every((p) => helped.has(p.id));
      if (!open && fin.island) { // the island itself, half see-through: the sea shows through it
        const veil = document.createElement("div");
        veil.className = "veil";
        Object.assign(veil.style, { left: `${fin.island.x}%`, top: `${fin.island.y}%`, width: `${fin.island.w}%`, height: `${fin.island.h}%` });
        spots.append(veil);
      }
      const el = spot(fin, `place cutout finale${open ? "" : " locked"}`);
      el.innerHTML = `<img src="${await cutOut(fin.picture)}" alt="" draggable="false">`;
      el.setAttribute("aria-label", open ? "The swan" : "The swan (locked)");
      let tries = 0;
      el.addEventListener("click", () => {
        if (open) return pick(fin, el);
        wait.restart();
        miss({ miss: fin.locked }, el, null, ++tries); // a little wiggle: "help all the friends first!"
      });
      if (open) setTimeout(() => say(fin.say), 900);
    }
    // After helping "continueAfter" animals (2), a round button goes on ("continue": a scene id, or "end").
    if (beat.continue && helped.size >= (beat.continueAfter ?? 2)) {
      const go = document.createElement("button");
      go.className = "go-on";
      go.type = "button";
      go.setAttribute("aria-label", "Continue");
      go.addEventListener("click", () => pick({ id: "continue", goto: beat.continue }, go));
      spots.append(go);
    }
    let picked = false;
    async function pick(s, el) {
      if (picked) return;
      picked = true;
      wait.stop();
      hush();
      buttons.forEach((b) => b.classList.toggle("dim", b !== el));
      el.classList.add("chosen");
      await say(s.say);
      setTimeout(() => resolve(s), 600);
    }
    // the map never picks by itself: it waits for the child, and only says the hint again now and then
    const wait = idle(beat, () => wait.restart());
  });
}

// Back down from the sky (after "pan" and "grow"): fade the whole scene out and in again.
async function leaveSky(beat) {
  const fade = beat.fade && !calm.matches;
  // a soft crossfade: the new picture comes in over the sky (no dark screen in between)
  const next = new Image();
  next.src = beat.picture;
  await loaded(next);
  if (fade) {
    next.className = "crossfade";
    next.alt = "";
    document.querySelector(".scene").append(next);
    await next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: "ease-in-out", fill: "forwards" }).finished;
  }
  world.querySelectorAll(".sky, .flyer").forEach((el) => el.remove());
  world.style.translate = "";
  backdrop.src = beat.picture;
  await backdrop.decode().catch(() => {});
  next.remove();
}

// A hungry tummy rumble, made in the browser: low filtered noise that gurgles, over a deep hum.
function rumble(seconds = 1.8) {
  sound ||= new AudioContext();
  const now = sound.currentTime;
  const length = Math.round(sound.sampleRate * seconds);
  const buffer = sound.createBuffer(1, length, sound.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let n = 0; n < length; n++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; data[n] = last * 3.5; }
  const noise = sound.createBufferSource();
  noise.buffer = buffer;
  const low = sound.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 180;
  const gurgle = sound.createGain();
  const wobble = sound.createOscillator();
  const wobbleDepth = sound.createGain();
  wobble.frequency.setValueAtTime(5, now);
  wobble.frequency.linearRampToValueAtTime(9, now + seconds);
  wobbleDepth.gain.value = 0.6;
  gurgle.gain.value = 0.7;
  wobble.connect(wobbleDepth).connect(gurgle.gain);
  const hum = sound.createOscillator();
  hum.type = "triangle";
  hum.frequency.setValueAtTime(75, now);
  hum.frequency.linearRampToValueAtTime(55, now + seconds);
  const humLevel = sound.createGain();
  humLevel.gain.value = 0.35;
  const out = sound.createGain();
  out.gain.setValueAtTime(0.0001, now);
  out.gain.exponentialRampToValueAtTime(1.6, now + 0.15);
  out.gain.setValueAtTime(1.6, now + seconds * 0.7);
  out.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
  noise.connect(low).connect(gurgle).connect(out);
  hum.connect(humLevel).connect(gurgle);
  out.connect(sound.destination);
  for (const node of [noise, wobble, hum]) { node.start(now); node.stop(now + seconds); }
}

// "arrive": the swan flies in from the right (the "flyer" pictures, mirrored to face left) from
// "from" to "to" for "seconds", at "fps", and lands there as the "stand" picture. Then the
// background switches between the "cry" pictures every "cryEvery" frames (the penguin crying),
// the tummy rumbles and the "bubble" {text, x, y, flip?} pops up, for "wait" milliseconds.
async function arrive(beat) {
  const [flyer, stand] = await Promise.all([Promise.all(beat.flyer.map(cutOut)), cutOut(beat.stand)]);
  for (const c of beat.cry || []) new Image().src = c;
  const pal = beat.actor ? await animActor(beat.actor) : null; // e.g. the crying chick
  const bird = document.createElement("img");
  bird.className = beat.noMirror ? "flyer" : "flyer mirror"; // noMirror: flies in from the left
  bird.alt = "";
  world.append(bird);
  const fps = beat.fps ?? 24;
  const frames = Math.round(fps * (beat.seconds ?? 2.5));
  const { from, to } = beat;
  const place = (x, y, size) => { bird.style.left = `${x}%`; bird.style.top = `${y}%`; bird.style.width = `${size}%`; };
  if (!calm.matches) {
    await new Promise((landed) => {
      let n = 0;
      const timer = setInterval(() => {
        const t = n / (frames - 1);
        const p = 1 - (1 - t) ** 2.2;          // fast at first, gliding softly down to land
        const dip = Math.sin(Math.PI * p) * -6; // a soft arc: a little higher in the middle
        bird.src = flyer[Math.floor(n / (beat.flap ?? 5)) % flyer.length];
        place(from.x + (to.x - from.x) * p, from.y + (to.y - from.y) * p + dip, from.size + (to.size - from.size) * p);
        if (++n === frames) { clearInterval(timer); landed(); }
      }, 1000 / fps);
    });
  }
  bird.className = beat.standFlip ? "flyer lands mirror" : "flyer lands"; // standing, facing right toward the penguin ("standFlip": facing left)
  bird.src = stand;
  place(to.x, to.y, to.size);
  // "swim": after landing, he walks into the water and swims on, in the same pose (the water hides
  // his feet: "sink" = how much of the bottom of the picture is under water), to "swim.to"
  if (beat.swim) {
    const w = beat.swim, end = w.to, sink = w.sink ?? 0.3;
    await later(w.pause ?? 700);
    const steps = Math.round(fps * (w.seconds ?? 3));
    for (let n = 1; n <= steps; n++) {
      const t = eased(n / steps);
      const x = to.x + (end.x - to.x) * t, y = to.y + (end.y - to.y) * t;
      const wet = Math.min(1, Math.max(0, (x - w.shore) / 4)); // in the water a little past the shore
      bird.style.clipPath = `inset(0 0 ${(wet * sink * 100).toFixed(1)}% 0)`;
      place(x, y + Math.sin(n / 6) * 0.4 * wet, to.size + ((end.size ?? to.size) - to.size) * t);
      if (calm.matches) { bird.style.clipPath = `inset(0 0 ${sink * 100}% 0)`; place(end.x, end.y, end.size ?? to.size); break; }
      await later(1000 / fps);
    }
    // a gentle bob on the water while he talks
    let k = 0;
    const bob = !calm.matches && setInterval(() => { k++; place(end.x, end.y + Math.sin(k / 6) * 0.4, end.size ?? to.size); }, 1000 / fps);
    const stopBob = () => bob && clearInterval(bob);
    setTimeout(stopBob, (beat.wait ?? 4500) + 4000);
  }
  // the penguin turns and cries, the tummy rumbles, and the bubble pops up
  if (beat.sound === "coo") coo();
  else if (beat.sound === "peep") { pluck(1046, 0, 0.14); pluck(1175, 0.15, 0.14); }
  else if (beat.sound !== "none") rumble();
  const el = makeBubble(beat.bubble, beat.bubbleLook);
  spots.append(el);
  if (beat.voice) setTimeout(() => say(beat.bubble.text, beat.voice), 600);
  return new Promise((resolve) => {
    let n = 0;
    const cry = beat.cry && setInterval(() => { showFrame(beat.cry[Math.floor(n++ / (beat.cryEvery ?? 6)) % beat.cry.length]); }, 1000 / fps);
    setTimeout(() => { clearInterval(cry); pal?.stop(); resolve(); }, beat.wait ?? 4500);
  });
}

// ---- The swan's long neck ("neck" and "dive") -----------------------------------------------
// The standing swan picture is cut into a body and a head; the neck between them is drawn here,
// so it can stretch as far as the child likes. Places in the picture, as fractions of its square:
const SWAN = {
  cut: 0.459,                       // the body is everything below this line
  base: [0.6, 0.459], baseW: 0.088, // where the neck leaves the body, and how thick it is there
  top: [0.542, 0.27], topW: 0.061,  // where the neck meets the head
  head: [0.5, 0.13, 0.69, 0.285],   // the head: left, top, right, bottom
  openHead: [0.5, 0.12, 0.72, 0.285], // the head with the beak open (the "open" picture)
};
const INK = "#34302b";        // the same soft dark ink as the swan picture (its lines are soft, not black)
const FEATHER = "#f4ecf4";    // the swan picture's own white (a little warm lilac, not pure white)
const FEATHER_SHADE = "#e9e1e9"; // a very soft shade, like the body's

async function swanPicture(src) {
  const img = new Image();
  img.src = await cutOut(src);
  await img.decode();
  return img;
}

// The neck, in the same style as the swan's body: a thin soft-dark ink line, white feathers, and a
// soft grey shadow along one side. Along a curve from "a" to "b", thinner toward "b".
function drawNeck(ink, a, ctrl, b, wa, wb, part = "all") { // part: "outline", "fill" or "all"
  const steps = 48;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * ctrl[0] + t ** 2 * b[0],
      (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * ctrl[1] + t ** 2 * b[1], wa + (wb - wa) * t]);
  }
  const line = Math.max(1.2, wa * 0.055); // as thin as the body's outline
  const stroke = (color, width, shift = 0) => {
    ink.strokeStyle = color;
    ink.lineCap = "round";
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0, w0] = pts[i - 1], [x1, y1, w1] = pts[i];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const nx = (-(y1 - y0) / len) * shift * w1, ny = ((x1 - x0) / len) * shift * w1; // to one side
      ink.beginPath();
      ink.moveTo(x0 + nx, y0 + ny);
      ink.lineTo(x1 + nx, y1 + ny);
      ink.lineWidth = width(w1);
      ink.stroke();
    }
  };
  if (part !== "fill") stroke(INK, (w) => w + line * 2); // the thin ink outline
  if (part === "outline") return;
  stroke(FEATHER, (w) => w);                      // the same white feathers as the body
  stroke(FEATHER_SHADE, (w) => w * 0.16, 0.36);   // a faint shade along the back of the neck, as soft as the body's
}

// The whole swan with its stretchy neck, drawn so it is all one bird: the neck outline goes
// under the body and the head, and the white neck over the seams, so no line cuts it apart.
function drawSwan(ink, img, X0, Y0, S, at, ctrl, turn = 0, headImg = img, box = SWAN.head) {
  const w = img.naturalWidth;
  const base = [X0 + SWAN.base[0] * S, Y0 + SWAN.base[1] * S];
  const far = Math.hypot(at[0] - base[0], at[1] - base[1]);
  ctrl ||= [(base[0] + at[0]) / 2, Math.min(base[1], at[1]) - 0.35 * far]; // a graceful arch
  drawNeck(ink, base, ctrl, at, SWAN.baseW * S, SWAN.topW * S, "outline");
  ink.drawImage(img, 0, SWAN.cut * w, w, (1 - SWAN.cut) * w, X0, Y0 + SWAN.cut * S, S, (1 - SWAN.cut) * S);
  drawNeck(ink, base, ctrl, at, SWAN.baseW * S, SWAN.topW * S, "fill");
  drawHead(ink, headImg, at, S, turn, box);
}

// The head, drawn so the point where the neck meets it sits at "at". S = the swan picture's size.
function drawHead(ink, img, at, S, turn = 0, box = SWAN.head) {
  const [l, t, r, b] = box;
  const w = img.naturalWidth;
  ink.save();
  ink.translate(at[0], at[1]);
  ink.rotate(turn);
  ink.drawImage(img, l * w, t * w, (r - l) * w, (b - t) * w,
    (l - SWAN.top[0]) * S, (t - SWAN.top[1]) * S, (r - l) * S, (b - t) * S);
  ink.restore();
}

function fitCanvas(canvas, w, h) {
  const dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ink = canvas.getContext("2d");
  ink.setTransform(dpr, 0, 0, dpr, 0, 0);
  ink.clearRect(0, 0, w, h);
  return ink;
}

// "neck": the penguin keeps crying ("cry" pictures) while the child drags the swan's head. The
// neck stretches to wherever it goes. When the head is over the "pit" {x, y, rx, ry} (marked by
// a bouncing "arrow"), the story goes on.
function neckGame(beat) {
  return new Promise(async (resolve) => {
    const img = await swanPicture(beat.stand);
    for (const c of beat.cry) new Image().src = c;
    const canvas = document.createElement("canvas");
    canvas.className = "neck";
    world.append(canvas);
    const arrow = document.createElement("div");
    arrow.className = "arrow";
    arrow.style.left = `${beat.arrow.x}%`;
    arrow.style.top = `${beat.arrow.y}%`;
    world.append(arrow);
    const swanArrow = document.createElement("div"); // "drag me": over the swan's head
    swanArrow.className = "arrow";
    world.append(swanArrow);
    const fps = beat.fps ?? 24;
    let frame = 0;
    const cry = setInterval(() => { showFrame(beat.cry[Math.floor(frame++ / (beat.cryEvery ?? 6)) % beat.cry.length]); }, 1000 / fps);

    let head = null; // where the head is, as fractions of the picture (null: resting on the swan)
    let grab = null; // the finger's distance from the head while dragging
    let done = false;
    const sizes = () => {
      const W = world.clientWidth, H = world.clientHeight, S = (beat.swan.size / 100) * W;
      return { W, H, S, X0: (beat.swan.x / 100) * W - S / 2, Y0: (beat.swan.y / 100) * H - S / 2 };
    };
    const headAt = () => {
      const { W, H, S, X0, Y0 } = sizes();
      return head ? [head[0] * W, head[1] * H] : [X0 + SWAN.top[0] * S, Y0 + SWAN.top[1] * S];
    };
    const draw = () => {
      const { W, H, S, X0, Y0 } = sizes();
      const ink = fitCanvas(canvas, W, H);
      const w = img.naturalWidth;
      const h = headAt();
      drawSwan(ink, img, X0, Y0, S, h);
      swanArrow.hidden = !!head; // once the head moves, the swan arrow goes; the pit arrow stays
      swanArrow.style.left = `${((h[0] + 0.01 * S) / W) * 100}%`;
      swanArrow.style.top = `${((h[1] - 0.2 * S) / H) * 100}%`;
    };
    const overPit = () => {
      const { W, H } = sizes();
      const [x, y] = headAt();
      return ((x / W - beat.pit.x / 100) / (beat.pit.rx / 100)) ** 2 + ((y / H - beat.pit.y / 100) / (beat.pit.ry / 100)) ** 2 < 1;
    };
    const toPicture = (e) => {
      const r = world.getBoundingClientRect();
      const { W, H } = sizes();
      return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)];
    };
    const finish = () => {
      if (done) return;
      done = true;
      wait.stop();
      clearInterval(cry);
      arrow.remove();
      swanArrow.remove();
      removeEventListener("resize", draw);
      crack(0.8);
      setTimeout(resolve, 500);
    };
    const moveTo = ([x, y]) => {
      const { W, H } = sizes();
      head = [Math.min(1, Math.max(0, x / W)), Math.min(1, Math.max(0, y / H))];
      draw();
      if (overPit()) finish();
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (done) return;
      const p = toPicture(e);
      const h = headAt();
      const { S } = sizes();
      if (Math.hypot(p[0] - h[0], p[1] - (h[1] - 0.07 * S)) > 0.16 * S) return; // only the head
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      grab = [p[0] - h[0], p[1] - h[1]];
      wait.restart();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!grab || done) return;
      const p = toPicture(e);
      moveTo([p[0] - grab[0], p[1] - grab[1]]);
      wait.restart();
    });
    canvas.addEventListener("pointerup", () => { grab = null; });
    addEventListener("resize", draw);
    draw();
    // nobody gets stuck: after a while the swan reaches into the pit by itself
    const wait = idle(beat, () => {
      const { W, H } = sizes();
      const from = headAt();
      const to = [(beat.pit.x / 100) * W, (beat.pit.y / 100) * H];
      let n = 0;
      const glide = setInterval(() => {
        const t = (1 - Math.cos(Math.PI * Math.min(1, ++n / fps))) / 2;
        moveTo([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
        if (n >= fps || done) clearInterval(glide);
      }, 1000 / fps);
    });
  });
}

// A soft "tink" when the swan's head bumps into the ice.
function tink() {
  sound ||= new AudioContext();
  const now = sound.currentTime;
  const tone = sound.createOscillator();
  const level = sound.createGain();
  tone.frequency.setValueAtTime(1500, now);
  tone.frequency.exponentialRampToValueAtTime(900, now + 0.15);
  level.gain.setValueAtTime(0.4, now);
  level.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
  tone.connect(level).connect(sound.destination);
  tone.start(now);
  tone.stop(now + 0.22);
}

// A pigeon's coo, made in the browser: three soft round "roo-coo-coo" notes that bend down.
function coo() {
  sound ||= new AudioContext();
  const now = sound.currentTime;
  [[0, 0.32, 420], [0.38, 0.22, 380], [0.66, 0.4, 400]].forEach(([at, length, pitch]) => {
    const tone = sound.createOscillator();
    const purr = sound.createOscillator();
    const purrDepth = sound.createGain();
    const soft = sound.createBiquadFilter();
    const level = sound.createGain();
    tone.type = "triangle";
    tone.frequency.setValueAtTime(pitch * 1.15, now + at);
    tone.frequency.exponentialRampToValueAtTime(pitch * 0.8, now + at + length);
    purr.frequency.value = 28; // the throaty flutter of a coo
    purrDepth.gain.value = 18;
    purr.connect(purrDepth).connect(tone.frequency);
    soft.type = "lowpass";
    soft.frequency.value = 900;
    level.gain.setValueAtTime(0.0001, now + at);
    level.gain.exponentialRampToValueAtTime(0.9, now + at + 0.06);
    level.gain.exponentialRampToValueAtTime(0.0001, now + at + length);
    tone.connect(soft).connect(level).connect(sound.destination);
    for (const node of [tone, purr]) { node.start(now + at); node.stop(now + at + length + 0.05); }
  });
}

// A friendly little car horn: two short "beep beep"s.
function honk() {
  sound ||= new AudioContext();
  const now = sound.currentTime;
  [0, 0.16].forEach((at) => {
    const level = sound.createGain();
    const soft = sound.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 1400;
    level.gain.setValueAtTime(0.0001, now + at);
    level.gain.exponentialRampToValueAtTime(0.25, now + at + 0.02);
    level.gain.setValueAtTime(0.25, now + at + 0.09);
    level.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.12);
    for (const pitch of [440, 554]) {
      const tone = sound.createOscillator();
      tone.type = "square";
      tone.frequency.value = pitch;
      tone.connect(soft);
      tone.start(now + at);
      tone.stop(now + at + 0.13);
    }
    soft.connect(level).connect(sound.destination);
  });
}

// "traffic": the road from above. Cars ("car", pointing down) come down the "lanes" (fractions of
// the picture's width). The swan with its wings spread ("wings") stands across the road at
// "swanY"; the child drags it from side to side. A car that meets the swan stops, beeps and
// counts a dot; a car the swan misses just drives on. After "goal" stopped cars, the pigeon
// ("walker") crosses the road safely. Quiet too long: the swan steps in front of the next car.
function traffic(beat) {
  return new Promise(async (resolve) => {
    if (beat.fade) await new Promise((r) => setTimeout(r, 1100)); // let the road fade in first
    const canvas = document.createElement("canvas");
    canvas.className = "traffic";
    world.append(canvas);
    const load = async (src, cut) => { const img = new Image(); img.src = cut ? await cutOut(src) : src; await img.decode(); return img; };
    const [car, wings, walker] = await Promise.all([load(beat.car, true), load(beat.wings, true), load(beat.walker, true)]);
    const lanes = beat.lanes || [0.43, 0.59];
    const goal = beat.goal ?? 10;
    const swanY = beat.swanY ?? 0.62;
    const CAR = beat.carSize ?? 0.24;   // the car picture's size, in picture widths
    const SWAN = beat.swanSize ?? 0.26; // the swan picture's size, in picture widths
    const low = Math.min(...lanes) - 0.04, high = Math.max(...lanes) + 0.04;
    let swanX = lanes[0], aim = swanX, stopped = 0, cars = [], tick = 0, nextCar = 20;
    let quiet = 0, hinted = false, done = false, walk = 0, bounce = 0;

    const toX = (e) => { const r = canvas.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
    let held = false;
    canvas.addEventListener("pointerdown", (e) => { held = true; canvas.setPointerCapture(e.pointerId); aim = toX(e); quiet = 0; });
    canvas.addEventListener("pointermove", (e) => { if (held) { aim = toX(e); quiet = 0; } });
    canvas.addEventListener("pointerup", () => { held = false; });
    canvas.addEventListener("pointercancel", () => { held = false; });

    const timer = setInterval(() => {
      const W = world.clientWidth, H = world.clientHeight;
      const ink = fitCanvas(canvas, W, H);
      const dt = 1 / 30;
      tick++;
      const len = CAR * W * 0.62;          // the car, front to back, on the screen
      const line = swanY * H - SWAN * W * 0.12; // where the wings start: the cars stop here
      const speed = H * 0.34;              // screen heights per second

      // the child (or, after a quiet while, the game) moves the swan
      if (!done && ++quiet > 30 * HINT_AFTER / 1000 && !hinted) { hinted = true; say(beat.hint); }
      if (!done && story.autoHelp && quiet > 30 * AUTO_AFTER / 1000) { // only with "autoHelp": the game waits for the child
        const coming = cars.filter((c) => !c.stop && c.front < line).sort((a, b) => b.front - a.front)[0];
        if (coming) aim = coming.x;
      }
      aim = Math.min(high, Math.max(low, aim));
      swanX += (aim - swanX) * 0.35;

      // new cars, one at a time per lane, never too close
      if (!done && tick >= nextCar) {
        const lane = lanes[Math.floor(Math.random() * lanes.length)];
        const behind = cars.filter((c) => c.x === lane).reduce((m, c) => Math.min(m, c.front), Infinity);
        const hues = beat.carHues || [0]; // each car its own colour: the car picture, hue-turned
        if (behind > len * 1.6) cars.push({ x: lane, front: -4, stop: 0, fade: 1, hue: hues[Math.floor(Math.random() * hues.length)] });
        nextCar = tick + 26 + Math.floor(Math.random() * 20);
      }

      for (const c of cars) {
        if (c.stop) { // stopped by the swan: wait, then turn back and fade away
          if (++c.stop > 22) c.fade -= 0.08;
          continue;
        }
        let go = done ? c.front + speed * 1.6 * dt : c.front + speed * dt;
        const ahead = cars.filter((o) => o !== c && o.x === c.x && o.front > c.front && o.fade > 0.4)
          .reduce((m, o) => Math.min(m, o.front), Infinity);
        if (go > ahead - len * 1.1) go = Math.max(c.front, ahead - len * 1.1); // wait behind
        const covered = Math.abs(swanX - c.x) < (beat.reach ?? SWAN * 0.28);
        if (!done && covered && c.front <= line + 2 && go >= line) {
          c.front = line;
          c.stop = 1;
          stopped++;
          bounce = 1;
          honk();
          setTimeout(tink, 250);
          if (stopped >= goal) { done = true; setTimeout(() => say(beat.cheer), 400); }
          continue;
        }
        c.front = go;
      }
      cars = cars.filter((c) => c.fade > 0 && c.front - len < H + 20);

      // draw: the parked cars ("parked" [{x, y, turn, hue}]: on the cross street, they never move),
      // then the cars on the road, then the swan over them, then the dots
      for (const p of beat.parked || []) {
        const s = CAR * W;
        ink.save();
        ink.translate(p.x * W, p.y * H);
        ink.rotate(((p.turn ?? 90) * Math.PI) / 180);
        ink.filter = p.hue ? `hue-rotate(${p.hue}deg)` : "none";
        ink.drawImage(car, -s / 2, -s / 2, s, s);
        ink.restore();
      }
      ink.filter = "none";
      for (const c of cars) {
        ink.globalAlpha = Math.max(0, c.fade);
        ink.filter = c.hue ? `hue-rotate(${c.hue}deg)` : "none";
        const s = CAR * W;
        ink.drawImage(car, c.x * W - s / 2, c.front - s * 0.81, s, s);
      }
      ink.filter = "none";
      ink.globalAlpha = 1;
      bounce *= 0.85;
      const s = SWAN * W * (1 + 0.06 * bounce);
      const bob = Math.sin(tick / 5) * H * 0.006;
      ink.drawImage(wings, swanX * W - s / 2, swanY * H - s / 2 + bob, s, s);

      const r = H * 0.022;
      for (let n = 0; n < goal; n++) {
        const x = W / 2 + (n - (goal - 1) / 2) * r * 2.8, y = H * 0.1;
        ink.beginPath();
        ink.arc(x, y, n < stopped ? r * 1.1 : r, 0, Math.PI * 2);
        ink.fillStyle = n < stopped ? "#f6c945" : "rgba(255,255,255,0.55)";
        ink.fill();
        ink.lineWidth = r * 0.3;
        ink.strokeStyle = n < stopped ? "#7a4f0c" : "rgba(60,60,60,0.5)";
        ink.stroke();
      }

      // the road is safe: the pigeon walks across, from the right side to the left
      if (done && cars.every((c) => c.stop || c.front > H + len)) {
        walk++;
        const t = Math.min(1, walk / 90);
        const [walkFrom, walkTo] = beat.walk || [0.88, 0.12]; // across the road, right to left
        const p = walkFrom + (walkTo - walkFrom) * t, ws = W * (beat.walkerSize ?? 0.17), hop = Math.abs(Math.sin(walk / 4)) * H * 0.015;
        ink.save();
        ink.translate(p * W, H * (beat.crossY ?? 0.78) - hop); // along the crosswalk
        ink.scale(-1, 1); // the picture faces right; the pigeon walks left
        ink.drawImage(walker, -ws / 2, -ws / 2, ws, ws);
        ink.restore();
        if (walk === 1) coo();
        if (walk === 120) { clearInterval(timer); canvas.remove(); resolve(); }
      }
    }, 1000 / 30);
  });
}

// "dive": inside the pit. The swan's head goes down, with its neck trailing up behind it, and the
// screen scrolls down past ice "spikes" [{side: "left"|"right", y, len}] (y in screen heights from
// the start, len in screen widths). The child drags the head from side to side; the ice stops it
// but never hurts it. After "seconds" of going down, the swan reaches the icy floor, where the
// "fish" picture lies.
function dive(beat) {
  return new Promise(async (resolve) => {
    const scene = document.querySelector(".scene");
    const canvas = document.createElement("canvas");
    canvas.className = "dive";
    scene.append(canvas);
    const [img, fish, open] = await Promise.all([swanPicture(beat.stand), beat.fish ? swanPicture(beat.fish) : null, beat.open ? swanPicture(beat.open) : null]);
    if (!calm.matches) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
    world.querySelectorAll(".neck").forEach((el) => el.remove());

    const WALL = 0.05, HEAD_Y = 0.36, THICK = 0.1;
    let spikes = beat.spikes;
    const depth = Math.max(...spikes.map((s) => s.y)) - HEAD_Y + 0.25; // how far down, in screen heights
    const FLOOR = depth + 0.86; // the icy floor of the pit, where the fish lies
    const speed = depth / (beat.seconds ?? 4);
    let s = 0, hx = 0.5, target = 0.5, neckX = 0.5, blocked = 0, bumped = false, last = 0;
    // after the bottom: "catch" (the beak opens and takes the fish), "up" (back up past other ice
    // spikes, "upSpikes", for "up" seconds) and "bright" (the light of the North Pole above)
    let phase = "down", dir = 1, caught = false, beakOpen = false, timeIn = 0, bright = 0;
    const CATCH = FLOOR - 0.48; // scrolled this far, the fish is right at the beak

    const size = () => ({ W: scene.clientWidth, H: scene.clientHeight });
    const radius = () => 0.05 * size().H;
    // does the head at x (fraction of the width), with the screen scrolled to s, touch the ice?
    const hits = (x, at) => {
      const { W, H } = size();
      const r = radius();
      const cx = x * W, cy = HEAD_Y * H;
      if (cx - r < WALL * W || cx + r > (1 - WALL) * W) return true;
      return spikes.some((sp) => {
        const sy = (sp.y - at) * H;
        const half = ((sp.thick ?? THICK) * H) / 2;
        const dy = Math.max(0, Math.abs(cy - sy) - r);
        if (dy >= half) return false;
        const reach = (WALL + (sp.len - WALL) * (1 - dy / half)) * W;
        return sp.side === "left" ? cx - r < reach : cx + r > W - reach;
      });
    };
    // the middle of the open water past the next spike, for helping
    const gap = () => {
      const next = dir > 0
        ? spikes.filter((sp) => sp.y - s > HEAD_Y - 0.12).sort((a, b) => a.y - b.y)[0]
        : spikes.filter((sp) => sp.y - s < HEAD_Y + 0.12).sort((a, b) => b.y - a.y)[0];
      if (!next) return 0.5;
      return next.side === "left" ? (next.len + 1 - WALL) / 2 : (WALL + 1 - next.len) / 2;
    };
    const steer = (e) => {
      const r = canvas.getBoundingClientRect();
      target = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    };
    canvas.addEventListener("pointerdown", (e) => { try { canvas.setPointerCapture(e.pointerId); } catch {} steer(e); });
    canvas.addEventListener("pointermove", (e) => { if (e.buttons) steer(e); });

    // a wobbly ice wall edge, the same at the same depth
    const jag = (y) => 0.006 * Math.sin(y * 17) + 0.004 * Math.abs(Math.sin(y * 53 + 1));
    const draw = () => {
      const { W, H } = size();
      const ink = fitCanvas(canvas, W, H);
      const deep = ink.createLinearGradient(0, 0, 0, H);
      deep.addColorStop(0, "#03060c");
      deep.addColorStop(1, "#0c1d38");
      ink.fillStyle = deep;
      ink.fillRect(0, 0, W, H);
      // the ice walls on both sides
      for (const side of [0, 1]) {
        ink.beginPath();
        ink.moveTo(side ? W : 0, 0);
        for (let y = 0; y <= H + 10; y += 10) {
          const x = (WALL + jag(y / H + s)) * W;
          ink.lineTo(side ? W - x : x, y);
        }
        ink.lineTo(side ? W : 0, H + 10);
        ink.closePath();
        const ice = ink.createLinearGradient(side ? W : 0, 0, side ? W - 0.07 * W : 0.07 * W, 0);
        ice.addColorStop(0, "#1d3a5c");
        ice.addColorStop(1, "#5d8fb8");
        ink.fillStyle = ice;
        ink.fill();
        ink.strokeStyle = "#bfe0f2";
        ink.lineWidth = 2;
        ink.stroke();
        // little icicles hanging from the wall
        ink.fillStyle = "#a8d2ea";
        for (let k = Math.floor(s * 6); k < (s + 1.2) * 6; k++) {
          const y = (k / 6 - s) * H;
          const x = (WALL + jag(k / 6)) * W;
          const len = (0.03 + 0.02 * Math.abs(Math.sin(k * 7.1))) * H;
          ink.beginPath();
          ink.moveTo(side ? W - x : x, y);
          ink.lineTo(side ? W - x - 0.012 * W : x + 0.012 * W, y + len * 0.3);
          ink.lineTo(side ? W - x : x, y + len);
          ink.closePath();
          ink.fill();
        }
      }
      // the ice spikes
      for (const sp of spikes) {
        const sy = (sp.y - s) * H;
        const half = ((sp.thick ?? THICK) * H) / 2;
        if (sy < -half || sy > H + half) continue;
        const tip = sp.len * W;
        const pts = sp.side === "left"
          ? [[0, sy - half], [tip, sy], [0, sy + half]]
          : [[W, sy - half], [W - tip, sy], [W, sy + half]];
        const shine = ink.createLinearGradient(pts[0][0], 0, pts[1][0], 0);
        shine.addColorStop(0, "#8fbedd");
        shine.addColorStop(1, "#eaf7ff");
        ink.beginPath();
        ink.moveTo(...pts[0]);
        ink.lineTo(...pts[1]);
        ink.lineTo(...pts[2]);
        ink.closePath();
        ink.fillStyle = shine;
        ink.fill();
        ink.strokeStyle = "#0b1622";
        ink.lineWidth = 3;
        ink.lineJoin = "round";
        ink.stroke();
        ink.beginPath(); // a white glint along the top edge
        ink.moveTo(pts[0][0] + (sp.side === "left" ? 8 : -8), sy - half * 0.55);
        ink.lineTo(pts[0][0] + (pts[1][0] - pts[0][0]) * 0.7, sy - half * 0.12);
        ink.strokeStyle = "rgba(255,255,255,0.8)";
        ink.lineWidth = 2;
        ink.stroke();
      }
      // the icy floor at the bottom, with the fish lying on it
      const fy = (FLOOR - s) * H;
      if (fy < H + 0.2 * H) {
        const floor = ink.createLinearGradient(0, fy, 0, fy + 0.2 * H);
        floor.addColorStop(0, "#9cc6e0");
        floor.addColorStop(1, "#3a6688");
        ink.beginPath();
        ink.moveTo(0, fy + 0.03 * H);
        ink.quadraticCurveTo(W / 2, fy - 0.03 * H, W, fy + 0.03 * H);
        ink.lineTo(W, H + 10);
        ink.lineTo(0, H + 10);
        ink.closePath();
        ink.fillStyle = floor;
        ink.fill();
        ink.strokeStyle = "#dff1fb";
        ink.lineWidth = 3;
        ink.stroke();
        if (fish && !caught) {
          const glow = ink.createRadialGradient(W / 2, fy, 0, W / 2, fy, 0.25 * H);
          glow.addColorStop(0, "rgba(255, 190, 110, 0.35)");
          glow.addColorStop(1, "rgba(255, 190, 110, 0)");
          ink.fillStyle = glow;
          ink.fillRect(W / 2 - 0.25 * H, fy - 0.25 * H, 0.5 * H, 0.5 * H);
          const F = 0.36 * H; // the fish picture is a square with the fish in its middle
          ink.drawImage(fish, W / 2 - F / 2, fy - F * 0.62, F, F);
        }
      }
      // the neck trailing out of the screen, and the head: beak down on the way down, up on the way up
      const S = 0.6 * H;
      const down = true; // on the way up too: the swan just pulls its head back, beak down, fish in the beak
      const at = down ? [hx * W - 0.075 * S, HEAD_Y * H - 0.01 * S] : [hx * W + 0.075 * S, HEAD_Y * H + 0.01 * S];
      const tail = down ? -0.1 * H : 1.1 * H;
      // the neck comes down and bends softly into the head from the side, the way the head is turned
      drawNeck(ink, [neckX * W, tail], [Math.min(neckX * W, at[0] - 0.12 * S), at[1] - 0.01 * H], at, SWAN.topW * S * 1.1, SWAN.topW * S);
      if (beakOpen && open) drawHead(ink, open, at, S, Math.PI / 2, SWAN.openHead);
      else drawHead(ink, img, at, S, down ? Math.PI / 2 : -Math.PI / 2);
      if (caught && fish) { // the fish, held in the beak
        const tip = down ? [at[0] + 0.07 * S, at[1] + 0.148 * S] : [at[0] - 0.07 * S, at[1] - 0.148 * S];
        const F = 0.26 * H;
        ink.drawImage(fish, tip[0] - F / 2, tip[1] - F / 2 + (down ? 0.03 : -0.03) * H, F, F);
      }
      if (bright > 0) { // the light from above: the North Pole
        const light = ink.createLinearGradient(0, 0, 0, H);
        light.addColorStop(0, `rgba(255, 252, 240, ${Math.min(1, bright * 1.6)})`);
        light.addColorStop(1, `rgba(235, 245, 255, ${Math.min(1, bright)})`);
        ink.fillStyle = light;
        ink.fillRect(0, 0, W, H);
      }
    };

    const step = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      if (phase === "catch") { // at the bottom: the head goes to the fish, the beak opens and takes it
        timeIn += dt;
        hx += (0.5 - hx) * Math.min(1, dt * 3);
        neckX += (hx - neckX) * Math.min(1, dt * 2.5);
        if (s < CATCH) s = Math.min(CATCH, s + speed * 0.7 * dt);
        else if (!beakOpen && !caught) { beakOpen = true; timeIn = 0; tink(); }
        else if (beakOpen && timeIn > 0.35) { beakOpen = false; caught = true; timeIn = 0; crack(0.5); }
        else if (caught && timeIn > 0.8) { // and now back up, past other spikes
          phase = "up";
          dir = -1;
          spikes = beat.upSpikes || beat.spikes;
          timeIn = 0;
        }
        draw();
        return;
      }
      if (phase === "bright") {
        bright = Math.min(1, bright + dt / 0.9);
        draw();
        if (bright >= 1) { clearInterval(timer); setTimeout(() => { canvas.remove(); resolve(); }, beat.wait ?? 300); }
        return;
      }
      const want = hx + Math.max(-1.8 * dt, Math.min(1.8 * dt, target - hx));
      if (!hits(want, s)) hx = want;
      const pace = dir > 0 ? speed : CATCH / (beat.up ?? 5);
      const next = s + dir * pace * dt;
      if (hits(hx, next)) {
        blocked += dt;
        if (!bumped) { tink(); bumped = true; }
        if (blocked > 1) target = gap(); // stuck for a moment: the swan finds the way by itself
      } else {
        s = Math.max(0, next);
        blocked = 0;
        bumped = false;
      }
      neckX += (hx - neckX) * Math.min(1, dt * 2.5);
      draw();
      if (phase === "down" && s >= depth) phase = "catch"; // the bottom: the fish is right below
      if (phase === "up" && s <= 0.05) phase = "bright";
    };
    const timer = setInterval(step, 1000 / 30);
  });
}

// "draw": the child draws on a sheet of paper with a finger, then taps the tick.
const CRAYONS = ["#e8232f", "#ffc629", "#1fa34a", "#1a8fe3", "#a253ce"];
const drawings = {}; // beat id -> the child's drawing, as a picture

function drawPicture(beat) {
  return new Promise((resolve) => {
    const pad = document.createElement("div");
    pad.className = "drawpad";
    pad.innerHTML = `<canvas width="600" height="600" aria-label="Paper to draw on"></canvas>
      <div class="tools"><div class="crayons"></div>
      <button class="done" type="button" aria-label="Done"><svg viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="m232.49 80.49l-128 128a12 12 0 0 1-17 0l-56-56a12 12 0 1 1 17-17L96 183L215.51 63.51a12 12 0 0 1 17 17Z"/></svg></button></div>`;
    const canvas = pad.querySelector("canvas");
    const ink = canvas.getContext("2d");
    ink.fillStyle = "#fffdf8"; // white paper, so the drawing reads on any picture
    ink.fillRect(0, 0, canvas.width, canvas.height);
    Object.assign(ink, { lineCap: "round", lineJoin: "round", lineWidth: 18, strokeStyle: CRAYONS[0] });
    let drew = false;

    const crayons = CRAYONS.map((color, n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `crayon${n ? "" : " on"}`;
      b.style.background = color;
      b.setAttribute("aria-label", `Crayon ${n + 1}`);
      b.addEventListener("click", () => {
        ink.strokeStyle = color;
        crayons.forEach((c) => c.classList.toggle("on", c === b));
      });
      return b;
    });
    pad.querySelector(".crayons").append(...crayons);

    // A point on the paper, in the canvas's own pixels.
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * (canvas.width / r.width), (e.clientY - r.top) * (canvas.height / r.height)];
    };
    canvas.addEventListener("pointerdown", (down) => {
      canvas.setPointerCapture(down.pointerId);
      wait.restart();
      ink.beginPath();
      ink.moveTo(...at(down));
      ink.lineTo(...at(down)); // a tap makes a dot
      ink.stroke();
      const move = (e) => { ink.lineTo(...at(e)); ink.stroke(); drew = true; };
      const up = () => { canvas.removeEventListener("pointermove", move); drew = true; wait.restart(); };
      canvas.addEventListener("pointermove", move);
      canvas.addEventListener("pointerup", up, { once: true });
    });

    const finish = () => {
      wait.stop();
      hush();
      if (drew) drawings[beat.id] = canvas.toDataURL("image/png");
      pad.remove();
      resolve();
    };
    pad.querySelector(".done").addEventListener("click", () => (drew ? finish() : say(beat.hint)));
    document.querySelector(".scene").append(pad);
    const wait = idle(beat, finish);
  });
}

// "reward": drag a treat from the bottom to each friend.
function giveTreats(beat) {
  return new Promise((resolve) => {
    const friends = beat.friends.map((f) => spot(f, "goal friend"));
    const picture = drawings[beat.treat.drawn] || beat.treat.picture; // the child's drawing, if there is one
    const treat = document.createElement("button");
    treat.type = "button";
    treat.className = "treat";
    treat.innerHTML = `<img src="${picture}" alt="" draggable="false">`;
    cards.replaceChildren(treat);
    const finish = () => { wait.stop(); hush(); cards.replaceChildren(); setTimeout(resolve, 600); };
    const left = () => friends.filter((f) => !f.classList.contains("given"));
    draggable(treat, left, (hit) => {
      wait.restart();
      if (!hit) return say(beat.hint);
      hit.classList.add("given", "happy");
      hit.innerHTML = `<img src="${picture}" alt="">`;
      if (!left().length) finish();
    });
    const wait = idle(beat, finish);
  });
}

// ---- Playing the story --------------------------------------------------------------------
// Where to go after beat number i: a fork card's "goto", else the beat's "next", else the next beat.
// ---- Helpers for the choice scenes (penguin and rooster) -----------------------------------
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const eased = (t) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2; // soft start, soft stop

// A character or thing on the picture ("actor"): a cut-out picture at {x, y, size} (percent).
async function actor(src, at, cls = "") {
  const el = document.createElement("img");
  el.className = `actor ${cls}`;
  el.alt = "";
  el.draggable = false;
  el.src = await cutOut(src);
  placeActor(el, at);
  world.append(el);
  return el;
}
function placeActor(el, { x, y, size }) {
  if (x != null) el.style.left = `${x}%`;
  if (y != null) el.style.top = `${y}%`;
  if (size != null) el.style.width = `${size}%`;
}
const cutAll = (list) => Promise.all((list || []).map(cutOut));

// The penguin crying: the background switches between the "cry" pictures. Returns "stop".
function crying(beat) {
  if (!beat.cry) return () => {};
  let n = 0;
  const timer = setInterval(() => { showFrame(beat.cry[Math.floor(n++ / (beat.cryEvery ?? 6)) % beat.cry.length]); }, 1000 / 24);
  return () => clearInterval(timer);
}

// The yellow arrow, at x, y (percent). "up" turns it to point up.
function arrowAt(x, y) {
  const el = document.createElement("div");
  el.className = "arrow";
  el.style.left = `${x}%`;
  el.style.top = `${y}%`;
  world.append(el);
  return el;
}
// An invisible tap area, e.g. over the swan.
function tapArea(at, onTap) {
  const el = spot(at, "hit");
  el.setAttribute("aria-label", "Tap");
  el.addEventListener("click", onTap);
  return el;
}

// Paper confetti falling from the top, drifting toward "to" {x, y} (percent), for "seconds".
function confetti(to = { x: 50, y: 60 }, seconds = 3) {
  const canvas = document.createElement("canvas");
  canvas.className = "confetti";
  world.append(canvas);
  const colors = ["#f6c945", "#e8735a", "#7fc4a8", "#8fb8e8", "#f3a6c8", "#fff3d1", "#b48ad6"];
  const W0 = world.clientWidth, H0 = world.clientHeight;
  const bits = Array.from({ length: 140 }, () => ({
    x: Math.random() * W0, y: -Math.random() * H0 * 0.8, vy: H0 * (0.18 + Math.random() * 0.2),
    turn: Math.random() * 6, spin: (Math.random() - 0.5) * 8, w: H0 * (0.012 + Math.random() * 0.012),
    color: colors[Math.floor(Math.random() * colors.length)], sway: Math.random() * 6,
  }));
  let t = 0;
  const timer = setInterval(() => {
    const W = world.clientWidth, H = world.clientHeight;
    const ink = fitCanvas(canvas, W, H);
    t += 1 / 30;
    ink.globalAlpha = Math.max(0, Math.min(1, (seconds - t) / 0.6));
    for (const b of bits) {
      b.y += b.vy / 30;
      b.x += ((to.x / 100) * W - b.x) * 0.012 + Math.sin(t * 3 + b.sway) * 0.6; // toward the happy one
      b.turn += b.spin / 30;
      ink.save();
      ink.translate(b.x, b.y);
      ink.rotate(b.turn);
      ink.scale(1, Math.abs(Math.cos(b.turn * 1.7)) + 0.15); // a little paper flipping as it falls
      ink.fillStyle = b.color;
      ink.fillRect(-b.w / 2, -b.w * 0.35, b.w, b.w * 0.7);
      ink.restore();
    }
    if (t >= seconds) { clearInterval(timer); canvas.remove(); }
  }, 1000 / 30);
}

// Wait "ms", or less if the child taps the screen.
function tapOrWait(ms) {
  return new Promise((resolve) => {
    const go = () => { removeEventListener("pointerdown", go); clearTimeout(timer); resolve(); };
    const timer = setTimeout(go, ms);
    setTimeout(() => addEventListener("pointerdown", go), 50);
  });
}

// A plucked guitar string, made in the browser (the Karplus-Strong trick: a burst of noise that
// rings through a short delay). And a short original happy tune on it.
const strings = new Map();
function pluck(freq, when, level = 0.25, length = 1.4) {
  sound ||= new AudioContext();
  const key = `${Math.round(freq)}|${length}`;
  if (!strings.has(key)) {
    const rate = sound.sampleRate, n = Math.round(rate * length), period = Math.round(rate / freq);
    const buffer = sound.createBuffer(1, n, rate);
    const d = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = i < period ? Math.random() * 2 - 1 : 0.497 * (d[i - period] + d[i - period + 1 >= i ? i - 1 : i - period + 1]);
    strings.set(key, buffer);
  }
  const src = sound.createBufferSource();
  src.buffer = strings.get(key);
  const gain = sound.createGain();
  gain.gain.value = level;
  src.connect(gain).connect(sound.destination);
  src.start(sound.currentTime + when);
}
function song(seconds = 3) {
  const hz = (m) => 440 * 2 ** ((m - 69) / 12); // a MIDI note number to a pitch
  const chords = [[48, 52, 55, 60, 64], [43, 50, 55, 59, 62], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60]]; // C G Am F
  const beat = 0.375;
  for (let k = 0; k * beat < seconds; k++) {
    const chord = chords[Math.floor(k / 2) % chords.length];
    chord.forEach((m, j) => pluck(hz(m), k * beat + j * (k % 2 ? 0.012 : 0.02), k % 2 ? 0.12 : 0.17)); // down, up strums
  }
  const tune = [76, 74, 72, 74, 76, 76, 76, null, 74, 74, 76, 79]; // a little "la la la" tune
  tune.forEach((m, k) => { if (m && k * beat * 0.5 + 0.1 < seconds) pluck(hz(m), k * beat * 0.5 + 0.1, 0.22, 0.9); });
}

// ---- "choose": three square picture buttons, and a question in the beat's "voice" -------------
// Penguin scene: the swan ("stand" at "swan") stands by the crying penguin ("cry").
// Rooster scene (a beat with "rooster"): the swan hovers, worried, over the drowning rooster.
async function choose(beat) {
  let stage = null, stopCry = () => {};
  if (beat.rooster) stage = await lakeStage(beat, beat.worried);
  else {
    if (beat.stand && beat.swan) await actor(beat.stand, beat.swan, "standing");
    stopCry = crying(beat);
    if (beat.actor) { const pal = await animActor(beat.actor); const before = stopCry; stopCry = () => { before(); pal.stop(); }; }
  }
  const ask = document.createElement("p");
  ask.className = "ask";
  ask.textContent = beat.say;
  document.querySelector(".scene").append(ask);
  const card = await tapCard(beat);
  ask.remove();
  cards.classList.add("leaving"); // the squares fade away
  await later(400);
  cards.replaceChildren();
  cards.classList.remove("leaving");
  stopCry();
  stage?.stop();
  return card;
}

// ---- The rooster's lake -------------------------------------------------------------------
// The drowning rooster flails ("drown" pictures, 24fps) and the swan hovers over him, bobbing.
async function lakeStage(beat, swanFrames = beat.worried) {
  const [drown, frames] = await Promise.all([cutAll(beat.drown), cutAll(swanFrames)]);
  const rooster = await actor(beat.drown[0], beat.rooster, "rooster");
  const swan = await actor(swanFrames[0], beat.swan, "swan");
  if (beat.swanFlip) swan.style.transform = "scaleX(-1)"; // "swanFlip": facing left, toward the rooster
  const st = { x: beat.swan.x, y: beat.swan.y, size: beat.swan.size, swanFrames: frames, roosterFrames: drown, flap: true, bob: true, rx: beat.rooster.x, ry: beat.rooster.y, rsize: beat.rooster.size };
  let n = 0;
  const timer = setInterval(() => {
    n++;
    rooster.src = st.roosterFrames[Math.floor(n / (st.roosterFrames.length > 2 ? 4 : 5)) % st.roosterFrames.length]; // slow, soft flapping
    if (st.flap) swan.src = st.swanFrames[Math.floor(n / 5) % st.swanFrames.length];
    placeActor(swan, { x: st.x, y: st.y + (st.bob ? Math.sin(n / 6) * 0.8 : 0), size: st.size });
    placeActor(rooster, { x: st.rx, y: st.ry, size: st.rsize });
  }, 1000 / 24);
  return { swan, rooster, st, stop: () => clearInterval(timer) };
}

// "lake": the rooster cries for help; the swan flies in from the left and hovers over him, and
// after half a second it looks worried.
async function lakeIntro(beat) {
  if (beat.fade) await later(1400); // the lake fades in fully first, and only then the rooster comes
  const stage = await lakeStage(beat, beat.fly);
  const { st } = stage;
  // first the whole lake, then softly closer to the rooster
  const zoom = String(beat.zoom ?? 1);
  stage.swan.style.opacity = 0;
  world.style.scale = "1";
  await later(beat.look ?? 1200);
  const steps = calm.matches ? 1 : 43; // 1.8 seconds at 24 frames a second
  for (let n = 1; n <= steps; n++) { world.style.scale = String(1 + (Number(zoom) - 1) * eased(n / steps)); await later(1000 / 24); }
  world.style.scale = zoom;
  spots.append(makeBubble(beat.bubble, beat.bubbleLook));
  say(beat.bubble.text, beat.voice);
  stage.swan.style.opacity = "";
  const { from } = beat, to = beat.swan;
  const frames = Math.round((beat.fps ?? 24) * (beat.seconds ?? 2.5));
  for (let n = 0; n <= frames; n++) {
    const p = 1 - (1 - n / frames) ** 2.2; // fast, then gliding softly to a stop
    st.x = from.x + (to.x - from.x) * p;
    st.y = from.y + (to.y - from.y) * p + Math.sin(Math.PI * p) * -5;
    st.size = from.size + (to.size - from.size) * p;
    await later(1000 / 24);
  }
  await later(500);
  st.swanFrames = await cutAll(beat.worried);
  await later(beat.wait ?? 900);
  stage.stop();
}

// Grows the swan into a new look over "ms": the new pictures fade in over the old, a bit bigger.
async function growInto(stage, frames, ms = 800) {
  const ghost = stage.swan.cloneNode();
  ghost.src = frames[0];
  world.append(ghost);
  const steps = Math.round(ms / (1000 / 24));
  for (let n = 1; n <= steps; n++) {
    const t = eased(n / steps);
    ghost.style.left = stage.swan.style.left;
    ghost.style.top = stage.swan.style.top;
    ghost.style.width = stage.swan.style.width;
    ghost.style.opacity = t;
    ghost.style.scale = 0.75 + 0.25 * t;
    stage.swan.style.opacity = 1 - t;
    await later(1000 / 24);
  }
  stage.st.swanFrames = frames;
  stage.swan.src = frames[0];
  stage.swan.style.opacity = 1;
  ghost.remove();
}

// Dragging the hovering swan: the finger moves it (and it flaps while it moves).
function dragSwan(stage, onMove) {
  const layer = document.createElement("div");
  layer.className = "drag-layer";
  world.append(layer);
  const toPct = (e) => { const r = world.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100]; };
  let grab = null;
  const ctl = { on: true, moved: false, remove: () => layer.remove() };
  layer.addEventListener("pointerdown", (e) => {
    e.preventDefault(); // a mouse drag must not select anything (the blue box)
    if (!ctl.on) return;
    const [x, y] = toPct(e);
    const r = world.getBoundingClientRect();
    const far = Math.hypot(((x - stage.st.x) / 100) * r.width, ((y - stage.st.y) / 100) * r.height);
    if (far > (stage.st.size / 100) * r.width * 0.6) return; // only the swan
    try { layer.setPointerCapture(e.pointerId); } catch {}
    grab = [x - stage.st.x, y - stage.st.y];
    stage.st.flap = true;
  });
  layer.addEventListener("pointermove", (e) => {
    if (!grab || !ctl.on) return;
    const [x, y] = toPct(e);
    stage.st.x = Math.min(97, Math.max(-92, x - grab[0]));
    stage.st.y = Math.min(90, Math.max(5, y - grab[1]));
    ctl.moved = true;
    onMove();
  });
  const up = () => { grab = null; if (ctl.on) stage.st.flap = false; };
  layer.addEventListener("pointerup", up);
  layer.addEventListener("pointercancel", up);
  return ctl;
}
// How far apart two places are on the screen, in swan sizes.
function apart(stage, x, y) {
  const W = world.clientWidth, H = world.clientHeight;
  return Math.hypot(((stage.st.x - x) / 100) * W, ((stage.st.y - y) / 100) * H) / ((stage.st.size / 100) * W);
}
// Glide the swan to x, y over "ms" (for helping, when nobody drags).
async function glideSwan(stage, x, y, ms = 1200, each = () => {}) {
  const { st } = stage, x0 = st.x, y0 = st.y, steps = Math.round(ms / (1000 / 24));
  for (let n = 1; n <= steps; n++) {
    const t = eased(n / steps);
    st.x = x0 + (x - x0) * t;
    st.y = y0 + (y - y0) * t;
    if (each() === false) return;
    await later(1000 / 24);
  }
}

// "wings": the swan's wings grow big; the child drags the swan down to the rooster, it grabs him
// by the shoulders and lifts him out. Up out of the water, the view widens to show the dry shore
// (with an arrow); there the swan lets him go, he jumps with joy, and confetti falls.
async function bigWings(beat) {
  const stage = await lakeStage(beat, beat.worried);
  const { st, rooster } = stage;
  const [big, held, happy, stand] = await Promise.all([cutAll(beat.big), cutOut(beat.held), cutAll(beat.happy), cutOut(beat.stand)]);
  await growInto(stage, big, 800);
  st.flap = false;
  let arrow = arrowAt(st.rx, st.ry - 14);
  let carrying = false, wide = false, done = false, grabY = 0;
  const hang = () => ((st.size * 0.42) * world.clientWidth) / world.clientHeight; // rooster under the feet
  const finish = new Promise((resolve) => {
    const check = () => {
      if (done) return false;
      if (!carrying && apart(stage, st.rx, st.ry - hang()) < 0.35) { // the feet reach the rooster
        carrying = true;
        grabY = st.y;
        st.roosterFrames = [held];
        crack(0.5);
        arrow?.remove();
        arrow = null;
      }
      if (carrying) { st.rx = st.x; st.ry = st.y + hang(); }
      if (carrying && !wide && st.y < grabY - 12) { // out of the water: the view widens
        wide = true;
        world.animate([{ scale: String(beat.zoom ?? 1) }, { scale: "1" }], { duration: 1000, easing: "ease-in-out" });
        world.style.scale = "1";
        arrow = arrowAt(beat.shore.x, beat.shore.y - 14);
      }
      if (wide && Math.hypot(st.rx - beat.shore.x, (st.ry - beat.shore.y) * 0.6) < 9) { // over the shore
        done = true;
        drag.on = false;
        resolve();
        return false;
      }
    };
    const drag = dragSwan(stage, () => { wait.restart(); check(); });
    const ticker = setInterval(() => { if (check() === false && done) clearInterval(ticker); }, 1000 / 24);
    // nobody dragging for a while: the swan does it by itself
    const wait = idle(beat, async () => {
      drag.on = false;
      st.flap = true;
      if (!carrying) await glideSwan(stage, st.rx, st.ry - hang(), 1200, check);
      check();
      if (!done) await glideSwan(stage, st.x, st.y - 16, 900, check);
      await later(1100);
      if (!done) await glideSwan(stage, beat.shore.x, beat.shore.y - hang(), 1500, check);
      check();
    });
    stage.cleanup = () => { drag.remove(); wait.stop(); clearInterval(ticker); };
    stage.slide = setInterval(() => { if (carrying && ext) slide(); }, 1000 / 24); // keeps sliding smoothly
  });
  await finish;
  stage.cleanup();
  arrow?.remove();
  // let go: the rooster lands on the grass and jumps with joy; the swan lands beside him
  const fall = { from: st.ry, to: beat.shore.y };
  for (let n = 1; n <= 8; n++) { st.ry = fall.from + (fall.to - fall.from) * eased(n / 8); await later(1000 / 24); }
  tink();
  st.roosterFrames = happy.length > 1 ? [happy[0], happy[0], happy[1], happy[1]] : happy;
  confetti({ x: beat.shore.x, y: beat.shore.y });
  glideSwan(stage, beat.shore.x + 13, beat.shore.y - 4, 700).then(() => {
    st.flap = false;
    st.bob = false;
    stage.swan.src = stand;
  });
  await later(900);
  await tapOrWait(beat.linger ?? 1000);
  stage.stop();
}

// "beak": the beak grows big; the child drags the swan to the rooster. He calms down, the swan
// tries to catch him three times and can't, and flies back up, sad.
async function bigBeak(beat) {
  const stage = await lakeStage(beat, beat.worried);
  const { st } = stage;
  const [big, snap, sad, calm] = await Promise.all([cutOut(beat.big), cutOut(beat.snap), cutAll(beat.sad), cutOut(beat.calm)]);
  const drown = st.roosterFrames;
  await growInto(stage, [big], 800);
  const arrow = arrowAt(st.x, st.y - 20);
  const home = { x: st.x, y: st.y };
  await new Promise((resolve) => {
    let met = false;
    const check = () => {
      placeActor(arrow, { x: st.x, y: st.y - 20 });
      if (!met && apart(stage, st.rx, st.ry - 8) < 0.45) { met = true; drag.on = false; wait.stop(); drag.remove(); resolve(); }
    };
    const drag = dragSwan(stage, () => { wait.restart(); check(); });
    const wait = idle(beat, () => glideSwan(stage, st.rx, st.ry - 16, 1300, () => { check(); return !met; }));
  });
  arrow.remove();
  st.roosterFrames = [calm]; // he stops crying and waits
  st.flap = false;
  const y0 = st.y;
  for (let k = 0; k < (beat.tries ?? 3); k++) { // snap... and miss
    stage.swan.src = snap;
    for (let n = 1; n <= 6; n++) { st.y = y0 + 5 * Math.sin((Math.PI * n) / 6); await later(1000 / 24); }
    stage.swan.src = big;
    tink();
    st.rx += k % 2 ? 1.2 : -1.2; // he slips away
    await later(350);
  }
  st.roosterFrames = drown;
  st.swanFrames = sad;
  st.flap = true;
  await glideSwan(stage, home.x, home.y, 1100);
  await later(700);
  stage.stop();
}


// "carry": the child drags the swan (a see-through "drag me" circle sits on it) down to the
// rooster. The swan picks him up with its "grab" ("beak" or "feet") and the child carries him to
// the dry shore (an arrow shows it, once the view widens). There he jumps with joy: confetti.
async function carry(beat) {
  const stage = await lakeStage(beat, beat.worried);
  const { st } = stage;
  const [held, happy, stand] = await Promise.all([cutOut(beat.held), cutAll(beat.happy), cutOut(beat.stand)]);
  st.flap = false;
  say(beat.drag); // "Drag Ducki to save the chicken!"
  const W = () => world.clientWidth, H = () => world.clientHeight;
  const flip = beat.swanFlip ? -1 : 1;
  // where the swan holds him, from the middle of the swan picture (fractions of its size)
  const [gx, gy] = beat.grab === "beak" ? [0.4, 0.04] : [-0.17, 0.17];
  const grabAt = () => [st.x + gx * flip * st.size, st.y + (gy * st.size * W()) / H()];
  const hang = () => (0.38 * st.rsize * W()) / H(); // from his top to his middle
  const handle = document.createElement("div");
  handle.className = "drag-me";
  world.append(handle);
  let arrow = arrowAt(st.rx, st.ry - 14);
  let carrying = false, done = false;
  // the dry shore ("land" {x0, x1, y0, y1}, percent): drop him anywhere on it
  const land = beat.land || { x0: 0, x1: 40, y0: 30, y1: 60 };
  const onLand = () => st.rx > land.x0 && st.rx < land.x1 && st.ry - hang() < land.y1; // over the shore (he hangs a little lower)
  // "extend": more land to the LEFT of the picture. While the swan carries him, the whole screen
  // slides left after the swan, and the meadow past the big tree comes into view.
  let ext = null, pan = 0;
  if (beat.extend) {
    ext = document.createElement("img");
    ext.className = "extend";
    ext.src = beat.extend;
    ext.alt = "";
    world.append(ext);
  }
  const slide = () => {
    const want = Math.min(0.94, Math.max(0, 0.5 - st.x / 100)); // keep the swan a third in from the left
    pan += (want - pan) * 0.15;
    world.style.translate = `calc(-50% + ${pan * world.clientWidth}px) -50%`;
  };
  const place = () => {
    placeActor(handle, { x: st.x, y: st.y, size: st.size * 0.55 });
    if (carrying) { const [x, y] = grabAt(); st.rx = x; st.ry = y + hang(); }
  };
  await new Promise((resolve) => {
    const check = () => {
      if (done) return false;
      place();
      const near = Math.hypot(((st.x - st.rx) / 100) * W(), ((st.y - st.ry) / 100) * H());
      if (!carrying && near < ((st.size + st.rsize) / 200) * W() * 0.9) { // the swan touches him: picked up!
        carrying = true;
        st.roosterFrames = [held];
        crack(0.5);
        arrow.remove();
        arrow = arrowAt(beat.shore.x, beat.shore.y - 14); // now: to the shore!
        place();
        if (world.style.scale && world.style.scale !== "1") { // from close up to the whole lake
          world.animate([{ scale: world.style.scale }, { scale: "1" }], { duration: 800, easing: "ease-in-out" });
          world.style.scale = "1";
        }
      }
      if (carrying && ext) slide();
      if (carrying && onLand()) { done = true; drag.on = false; resolve(); return false; }
    };
    const drag = dragSwan(stage, () => { wait.restart(); check(); });
    const ticker = setInterval(() => { if (check() === false) clearInterval(ticker); }, 1000 / 24);
    const wait = idle(beat, async () => { // nobody dragging for a while: the swan does it by itself
      drag.on = false;
      st.flap = true;
      const goTo = (px, py, ms) => glideSwan(stage, px, py, ms, check);
      if (!carrying) { const [x, y] = grabAt(); await goTo(st.x + st.rx - x, st.y + (st.ry - hang()) - y, 1300); }
      check();
      if (!done) await goTo(st.x, st.y - 14, 900);
      await later(1100);
      if (!done) await goTo(beat.shore.x - (grabAt()[0] - st.x), beat.shore.y - hang() - (grabAt()[1] - st.y), 1500);
      check();
    });
    stage.cleanup = () => { drag.remove(); wait.stop(); clearInterval(ticker); };
  });
  stage.cleanup();
  setTimeout(() => clearInterval(stage.slide), 1500);
  handle.remove();
  arrow?.remove();
  // let go: he lands on the grass and jumps with joy; the swan lands beside him
  const from = { x: st.rx, y: st.ry };
  const spot = { x: Math.min(land.x1 - 12, Math.max(land.x0 + 8, st.rx)), y: beat.ground ?? beat.shore.y }; // on the grass
  for (let n = 1; n <= 10; n++) { const t = eased(n / 10); st.rx = from.x + (spot.x - from.x) * t; st.ry = from.y + (spot.y - from.y) * t; await later(1000 / 24); }
  tink();
  st.roosterFrames = happy.length > 1 ? [happy[0], happy[0], happy[1], happy[1]] : happy;
  confetti({ x: st.rx, y: st.ry });
  glideSwan(stage, st.rx + 10, st.ry - 3, 700).then(() => { st.flap = false; st.bob = false; stage.swan.src = stand; });
  await later(900);
  if (beat.thanks) { // "Thank you! You saved my life!": a bubble over him, in his voice
    const tall = (0.91 * parseFloat(beat.bubbleLook?.width || 15) * W()) / H() + 2; // the bubble stays on the screen
    const top = Math.max(st.ry - (0.4 * st.rsize * W()) / H(), tall);
    spots.append(makeBubble({ text: beat.thanks, x: st.rx + 2, y: top }, beat.bubbleLook));
    await say(beat.thanks, beat.voice);
  }
  await tapOrWait(beat.linger ?? 1000);
  stage.stop();
}

// "wood": the swan flies left (the screen slides with it, to the meadow past the tree), picks up
// a piece of wood ("wood", lying at "pick"), brings it back and drops it by the rooster. He holds
// on and tries to float... but the wood sinks. Then the squares come back.
async function woodTry(beat) {
  const stage = await lakeStage(beat, beat.worried);
  const { st } = stage;
  st.flap = true;
  if (world.style.scale && world.style.scale !== "1") {
    world.animate([{ scale: world.style.scale }, { scale: "1" }], { duration: 700, easing: "ease-in-out" });
    world.style.scale = "1";
  }
  const ext = document.createElement("img");
  ext.className = "extend";
  ext.src = beat.extend;
  ext.alt = "";
  world.append(ext);
  const wood = await actor(beat.wood, { ...beat.pick, size: 11 }, "wood");
  let pan = 0;
  const slide = () => {
    const want = Math.min(0.94, Math.max(0, 0.5 - st.x / 100));
    pan += (want - pan) * 0.15;
    world.style.translate = `calc(-50% + ${pan * world.clientWidth}px) -50%`;
  };
  const ticker = setInterval(slide, 1000 / 24);
  let carry = false;
  const follow = () => { if (carry) placeActor(wood, { x: st.x + (beat.swanFlip ? -0.15 : 0.15) * st.size, y: st.y + 9 }); };
  const home = { x: st.x, y: st.y };
  await glideSwan(stage, beat.pick.x + 6, beat.pick.y - 12, 2200, follow); // over to the meadow...
  crack(0.4);
  carry = true;
  await later(300);
  await glideSwan(stage, st.rx + 4, st.ry - 18, 2200, follow);           // ...and back to the rooster
  carry = false;
  for (let n = 1; n <= 10; n++) { placeActor(wood, { x: st.rx - 4, y: st.ry - 9 + 13 * eased(n / 10) }); await later(1000 / 24); }
  tink();
  st.roosterFrames = await cutAll([beat.calm]); // he holds on, hopeful...
  await later(1100);
  for (let n = 1; n <= 24; n++) { // ...but the wood sinks
    placeActor(wood, { x: st.rx - 4, y: st.ry + 4 + 4 * (n / 24) });
    wood.style.opacity = String(1 - n / 24);
    await later(1000 / 24);
  }
  st.roosterFrames = await cutAll(beat.drown);
  await glideSwan(stage, home.x, home.y, 1000);
  await later(1200);
  clearInterval(ticker);
  stage.stop();
}

// "wheat": the swan flies over to the shore and scatters wheat on the ground, so the rooster
// will swim to it... but he can't. The swan looks sad and confused; after "seconds" the squares
// come back.
async function wheat(beat) {
  const stage = await lakeStage(beat, beat.worried);
  const { st } = stage;
  const [grain, sad] = await Promise.all([cutOut(beat.grain), cutAll(beat.sad)]);
  st.flap = true;
  const home = { x: st.x, y: st.y };
  await glideSwan(stage, beat.shore.x + 12, beat.shore.y - 14, 1200);
  const falling = [];
  const timer = setInterval(() => {
    if (falling.length < 22 && Math.random() < 0.6) { // grains drop from the swan's beak
      const el = document.createElement("img");
      el.className = "actor grain";
      el.src = grain;
      el.alt = "";
      world.append(el);
      falling.push({ el, x: st.x + (beat.swanFlip ? -0.4 : 0.4) * st.size + (Math.random() - 0.5) * 3, y: st.y, v: 0.8 + Math.random() * 0.5, land: beat.shore.y - 2 + Math.random() * 6, sway: Math.random() * 6 });
    }
    for (const g of falling) {
      if (g.y < g.land) g.y = Math.min(g.land, g.y + g.v);
      placeActor(g.el, { x: g.x + (g.y < g.land ? Math.sin(g.y / 4 + g.sway) * 0.6 : 0), y: g.y, size: 5 });
    }
  }, 1000 / 24);
  await later(1600);
  st.swanFrames = sad; // he doesn't come: sad and confused
  await later(500);
  await glideSwan(stage, home.x, home.y, 1100);
  await later(Math.max(0, (beat.seconds ?? 3) * 1000 - 1600));
  clearInterval(timer);
  falling.forEach((g) => g.el.remove());
  stage.stop();
}

// ---- The penguin's rope and guitar --------------------------------------------------------
// "rope": a rope under the swan's wing, the yellow arrow over the swan. Tap it: the rope goes down
// into the pit and the penguin waits, hopeful. Tap again: it comes back up... with nothing on it,
// and the penguin cries again. Then the choices come back.
async function ropeGame(beat) {
  const stopCry1 = crying(beat);
  const swan = await actor(beat.stand, beat.swan, "standing");
  const coil = await actor(beat.coil, { x: beat.wing.x, y: beat.wing.y, size: 9 }, "coil"); // under the wing
  const canvas = document.createElement("canvas");
  canvas.className = "rope";
  world.append(canvas);
  const W = () => world.clientWidth, H = () => world.clientHeight;
  const hand = () => [(beat.wing.x / 100) * W(), (beat.wing.y / 100) * H()];
  let end = null, empty = false;
  const draw = () => {
    const ink = fitCanvas(canvas, W(), H());
    if (!end) return;
    const a = hand(), b = [(end[0] / 100) * W(), (end[1] / 100) * H()];
    const sag = [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + 0.08 * H()];
    for (const [color, width] of [["#4a2c0f", 0.016], ["#a8743f", 0.010]]) {
      ink.beginPath();
      ink.moveTo(...a);
      ink.quadraticCurveTo(...sag, ...b);
      ink.strokeStyle = color;
      ink.lineWidth = width * H();
      ink.lineCap = "round";
      ink.stroke();
    }
    ink.setLineDash([0.008 * H(), 0.012 * H()]); // the rope's twist
    ink.strokeStyle = "#6e4720";
    ink.lineWidth = 0.004 * H();
    ink.beginPath();
    ink.moveTo(...a);
    ink.quadraticCurveTo(...sag, ...b);
    ink.stroke();
    ink.setLineDash([]);
    if (empty) { // the frayed empty end
      for (const d of [-1, 0, 1]) {
        ink.beginPath();
        ink.moveTo(...b);
        ink.lineTo(b[0] + d * 0.012 * H(), b[1] + 0.025 * H());
        ink.strokeStyle = "#a8743f";
        ink.lineWidth = 0.004 * H();
        ink.stroke();
      }
    }
  };
  // 1. the rope is under the swan's wing, the yellow arrow over the swan: tap the rope (or the swan)
  const top = beat.swan.y - (beat.swan.size * W()) / H() / 2.4;
  let arrow = arrowAt(beat.swan.x + 2, top);
  await new Promise((resolve) => {
    const area = tapArea({ x: (beat.swan.x + beat.wing.x) / 2, y: beat.swan.y, size: beat.swan.size * 0.8 }, () => { wait.stop(); area.remove(); resolve(); });
    const wait = idle(beat, () => area.click());
  });
  arrow.remove();
  quack();
  // 2. down it goes, into the pit, all by itself; the penguin stops crying and waits, hopeful
  coil.style.width = "6%";
  const start = [beat.wing.x + 4, beat.wing.y + 6], down = [beat.pit.x, beat.pit.y + 2];
  for (let n = 1; n <= 30; n++) {
    const t = eased(n / 30);
    end = [start[0] + (down[0] - start[0]) * t, start[1] + (down[1] - start[1]) * t - Math.sin(Math.PI * t) * 8];
    draw();
    await later(1000 / 24);
  }
  tink();
  stopCry1();
  showFrame(beat.waiting);
  await later(800);
  // 3. tap again: the rope comes back up
  arrow = arrowAt(beat.pit.x, beat.pit.y - 16);
  arrow.classList.add("up");
  await new Promise((resolve) => {
    const scene = document.querySelector(".scene");
    const go = (e) => { if (e?.target?.closest?.(".back, .to-map, .skip-map")) return; scene.removeEventListener("pointerdown", go); wait.stop(); resolve(); };
    setTimeout(() => scene.addEventListener("pointerdown", go), 0);
    const wait = idle({ hint: beat.pullHint }, () => go());
  });
  arrow.remove();
  empty = true;
  const from = end.slice(), to = [beat.wing.x + 4, beat.wing.y + 4];
  for (let n = 1; n <= 24; n++) { const t = eased(n / 24); end = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t - Math.sin(Math.PI * t) * 12]; draw(); await later(1000 / 24); }
  await later(700); // ...nothing on it. The penguin sees, and cries again
  const stopCry2 = crying(beat);
  await later(1800);
  stopCry2();
}

// "guitar": a guitar floats down into the swan's wings; the penguin stops crying and waits. Tap
// the swan (or the arrow): it sings and plays with its eyes closed for "seconds". At "cryAt" the
// penguin cries again, the guitar is gone, and the swan turns sad. Then the choices come back.
async function guitarGame(beat) {
  let stopCry = crying(beat);
  const [holding, sing, sad, stand] = await Promise.all([cutOut(beat.holding), cutAll(beat.sing), cutOut(beat.sad), cutOut(beat.stand)]);
  const swan = await actor(beat.stand, beat.swan, "standing");
  const land = { x: beat.swan.x + 4, y: beat.swan.y + 4 };
  const guitar = await actor(beat.guitar, { x: land.x, y: -20, size: 15 }, "guitar");
  const steps = 60; // two and a half unhurried seconds
  for (let n = 1; n <= steps; n++) {
    const t = eased(n / steps);
    placeActor(guitar, { x: land.x + Math.sin(t * Math.PI * 2) * 2, y: -20 + (land.y + 20) * t });
    guitar.style.rotate = `${Math.sin(t * Math.PI * 3) * 10}deg`;
    await later(1000 / 24);
  }
  guitar.remove();
  swan.src = holding; // wings open, the guitar in them
  stopCry();
  showFrame(beat.waiting);
  pluck(196, 0, 0.2);
  const top = beat.swan.y - (beat.swan.size * world.clientWidth) / world.clientHeight / 2.4;
  const arrow = arrowAt(beat.swan.x + 2, top);
  await new Promise((resolve) => {
    const area = tapArea({ x: beat.swan.x, y: beat.swan.y, size: beat.swan.size * 0.7 }, () => { wait.stop(); area.remove(); resolve(); });
    const wait = idle(beat, () => area.click());
  });
  arrow.remove();
  const seconds = beat.seconds ?? 3, frames = Math.round(seconds * 24);
  if (beat.song) { const music = new Audio(beat.song); music.play().catch(() => {}); setTimeout(() => music.pause(), seconds * 1000); }
  else song(seconds);
  for (let n = 0; n < frames; n++) {
    swan.src = sing[Math.floor(n / 6) % sing.length];
    swan.style.rotate = `${Math.sin(n / 4) * 3}deg`; // swaying with the music
    if (n === Math.round((beat.cryAt ?? 2.85) * 24)) stopCry = crying(beat);
    await later(1000 / 24);
  }
  swan.style.rotate = "";
  swan.src = stand; // the guitar is gone...
  await later(1000 / 8);
  swan.src = sad; // ...and the swan is sad
  await later(1600);
  stopCry();
}

// ---- "deliver": the swan brings the fish to the penguin ------------------------------------
// The swan stands where it was; its long neck goes down into the pit and its head comes up out of
// it, carrying the glowing fish, over the penguin's "mouth". The penguin opens wide ("open"),
// the fish drops in, he swallows ("swallow") and jumps with joy ("happy"), and confetti falls
// while the neck goes back home.
function deliver(beat) {
  return new Promise(async (resolve) => {
    const [img, fish] = await Promise.all([swanPicture(beat.stand), swanPicture(beat.fish)]);
    for (const p of [beat.open, ...beat.swallow, ...beat.happy]) new Image().src = p;
    const canvas = document.createElement("canvas");
    canvas.className = "neck";
    world.append(canvas);
    const sizes = () => {
      const W = world.clientWidth, H = world.clientHeight, S = (beat.swan.size / 100) * W;
      return { W, H, S, X0: (beat.swan.x / 100) * W - S / 2, Y0: (beat.swan.y / 100) * H - S / 2 };
    };
    // the head's way: out of the pit, up and over to above the penguin's mouth
    const spot = () => {
      const { W, H, S } = sizes();
      return { pit: [(beat.pit.x / 100) * W, (beat.pit.y / 100) * H], over: [(beat.mouth.x / 100) * W - 0.07 * S, (beat.mouth.y / 100) * H - 0.148 * S - 0.12 * H] };
    };
    let head = 0, turn = -Math.PI / 2, glow = 0, fishAt = null, home = 0; // head: 0 = in the pit, 1 = over the penguin
    const draw = () => {
      const { W, H, S, X0, Y0 } = sizes();
      const ink = fitCanvas(canvas, W, H);
      const rest = [X0 + SWAN.top[0] * S, Y0 + SWAN.top[1] * S];
      const { pit, over } = spot();
      let at;
      if (home > 0) { // going home: straight back from the penguin to the body, one long soft neck
        at = [over[0] + (rest[0] - over[0]) * home, over[1] + (rest[1] - over[1]) * home];
        drawSwan(ink, img, X0, Y0, S, at, null, turn * (1 - home));
        return;
      }
      // one long neck from the body, the head rising out of the pit and over to the penguin
      at = [pit[0] + (over[0] - pit[0]) * head, pit[1] + (over[1] - pit[1]) * head - Math.sin(Math.PI * head) * 0.08 * H];
      drawSwan(ink, img, X0, Y0, S, at, null, turn);
      // the fish: in the beak (glowing), or falling into the penguin's mouth
      const tip = [at[0] + Math.cos(turn) * 0.148 * S - Math.sin(turn) * 0.07 * S, at[1] + Math.sin(turn) * 0.148 * S + Math.cos(turn) * 0.07 * S];
      const f = fishAt || tip;
      if (fishAt !== false) {
        if (glow > 0) {
          const g = ink.createRadialGradient(f[0], f[1], 0, f[0], f[1], 0.14 * H);
          g.addColorStop(0, `rgba(255, 236, 150, ${0.75 * glow})`);
          g.addColorStop(1, "rgba(255, 236, 150, 0)");
          ink.fillStyle = g;
          ink.fillRect(f[0] - 0.14 * H, f[1] - 0.14 * H, 0.28 * H, 0.28 * H);
        }
        const F = 0.2 * H;
        ink.drawImage(fish, f[0] - F / 2, f[1] - F / 2 + 0.03 * H, F, F);
      }
    };
    const tick = () => later(1000 / 24);
    for (let n = 1; n <= 34; n++) { // up out of the pit, turning to look down at the penguin
      head = eased(n / 34);
      turn = -Math.PI / 2 + Math.PI * head;
      if (n === 24) showFrame(beat.open); // the fish begins to glow: the penguin opens wide
      glow = Math.max(0, (n - 22) / 12);
      draw();
      await tick();
    }
    for (let n = 0; n < 12; n++) { glow = 0.75 + 0.25 * Math.sin(n / 2); draw(); await tick(); } // shining
    const { S, H } = sizes();
    const { over } = spot();
    const start = [over[0] + 0.07 * S, over[1] + 0.148 * S];
    const mouth = [(beat.mouth.x / 100) * world.clientWidth, (beat.mouth.y / 100) * H];
    for (let n = 1; n <= 12; n++) { // the fish falls
      const t = n / 12;
      fishAt = [start[0] + (mouth[0] - start[0]) * t, start[1] + (mouth[1] - start[1]) * t * t];
      draw();
      await tick();
    }
    fishAt = false;
    tink();
    for (let n = 0; n < 24; n++) { showFrame(beat.swallow[Math.floor(n / 6) % beat.swallow.length]); draw(); await tick(); } // gulp
    confetti({ x: beat.mouth.x, y: beat.mouth.y }, 3);
    let n = 0;
    const joy = setInterval(() => { showFrame(beat.happy[Math.floor(n++ / 5) % beat.happy.length]); }, 1000 / 24);
    for (let k = 1; k <= 18; k++) { home = eased(k / 18); draw(); await tick(); } // and the neck goes softly home
    await tapOrWait(beat.linger ?? 1000);
    clearInterval(joy);
    canvas.remove();
    resolve();
  });
}

// Waits until a picture has loaded (or failed), without needing it on the screen.
const loaded = (img) => (img.complete && img.naturalWidth ? Promise.resolve() : new Promise((ok) => { img.addEventListener("load", ok, { once: true }); img.addEventListener("error", ok, { once: true }); }));

// ---- The chick who fell out of her nest ---------------------------------------------------
// A character on the picture that moves through its "frames" ({frames, x, y, size, every, flip}).
async function animActor(a) {
  const pal = { frames: await cutAll(a.frames) };
  pal.el = await actor(a.frames[0], a, "pal");
  world.querySelectorAll(".pal-ghost").forEach((el) => el.remove());
  if (a.flip) pal.el.style.transform = "scaleX(-1)";
  let n = 0;
  const timer = setInterval(() => { pal.el.src = pal.frames[Math.floor(n++ / (a.every ?? 6)) % pal.frames.length]; }, 1000 / 24);
  pal.stop = () => clearInterval(timer);
  return pal;
}

// A tall picture ("tall") over the whole screen, contained: the whole tree from afar.
async function tallView(src) {
  const view = document.createElement("div");
  view.className = "tall-view";
  const img = new Image();
  img.src = src;
  img.alt = "";
  await loaded(img);
  view.append(img);
  document.querySelector(".scene").append(view);
  return { view, img };
}

// "descend": the tall tree, from its top down to the ground ("seconds"), then the ground scene.
async function descend(beat) {
  // the tall tree goes on the screen right away (no other picture flashes first)
  const tree = document.createElement("div");
  tree.className = "tall";
  const img = new Image();
  img.src = beat.tall;
  img.alt = "";
  tree.append(img);
  world.append(tree);
  await loaded(img);
  // the chick is ready before the camera moves, and sits at the foot of the tree the whole way down
  const next = story.beats[story.beats.indexOf(beat) + 1] || {};
  const [chick] = await Promise.all([cutAll(next.actor?.frames), cutAll(next.flyer), next.stand ? cutOut(next.stand) : null]);
  const W = world.clientWidth, H = world.clientHeight;
  const travel = (W * img.naturalHeight) / img.naturalWidth - H;
  let ghost = null;
  if (next.actor && chick.length) {
    const a = next.actor;
    const onTree = new Image(); // on the tall tree, where she will be when we reach the ground
    onTree.src = chick[0];
    onTree.className = "on-tree";
    Object.assign(onTree.style, { left: `${a.x}%`, top: `${travel + (a.y / 100) * H}px`, width: `${a.size}%` });
    if (a.flip) onTree.style.transform = "scaleX(-1)";
    tree.append(onTree);
    ghost = new Image(); // and the same chick on the ground picture underneath
    ghost.className = "pal-ghost actor";
    ghost.src = chick[0];
    placeActor(ghost, a);
    if (a.flip) ghost.style.transform = "scaleX(-1)";
    world.append(ghost);
  }
  if (beat.fade) await later(400);
  const steps = Math.round((beat.seconds ?? 5) * 24);
  if (!calm.matches) {
    for (let n = 0; n <= steps; n++) { tree.style.translate = `0 ${-travel * eased(n / steps)}px`; await later(1000 / 24); }
    await tree.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: "forwards" }).finished;
  }
  tree.remove();
}

// "zoom" (the magnifying glass): the whole tree from afar; every tap zooms in closer to the nest
// ("at" {x, y}, percent of the tall picture; "zooms": how close each tap goes), and at the end the
// nest close up ("close"). Then back to the cards.
async function zoomTree(beat) {
  const { view, img } = await tallView(beat.tall);
  // where the nest is on the screen (the picture is "contained": whole, in the middle)
  const W = view.clientWidth, H = view.clientHeight, ar = img.naturalWidth / img.naturalHeight;
  const w = Math.min(W, H * ar), h = w / ar;
  const nx = (W - w) / 2 + (beat.at.x / 100) * w, ny = (H - h) / 2 + (beat.at.y / 100) * h;
  img.style.transformOrigin = `${nx}px ${ny}px`;
  const zooms = beat.zooms || [1, 2, 3.5, 6];
  const glass = document.createElement("div");
  glass.className = "glass-ring";
  glass.style.left = `${nx}px`;
  glass.style.top = `${ny}px`;
  view.append(glass);
  for (let k = 1; k < zooms.length; k++) {
    await new Promise((resolve) => {
      const go = () => { wait.stop(); view.removeEventListener("click", go); resolve(); };
      view.addEventListener("click", go);
      const wait = idle(beat, go);
    });
    tink();
    const from = zooms[k - 1], to = zooms[k];
    for (let n = 1; n <= 14; n++) { img.style.scale = String(from + (to - from) * eased(n / 14)); await later(1000 / 24); }
  }
  // and now the nest, close up: the baby chicks
  const close = new Image();
  close.src = beat.close;
  close.className = "close";
  await loaded(close);
  view.append(close);
  glass.remove();
  await close.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, fill: "forwards" }).finished;
  pluck(880, 0, 0.12); pluck(988, 0.12, 0.12); // peep peep
  await later(beat.hold ?? 2500);
  await view.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: "forwards" }).finished;
  view.remove();
}

// "try": something that doesn't help (yet). The swan stands by the crying chick; a "prop" moves
// along its "path" (or the child's drawing: prop.drawn = the draw beat's id); she may calm down
// for a moment ("calm" pictures) and then cries again, and the swan looks sad ("sad").
async function tryProp(beat) {
  const swan = await actor(beat.stand, beat.swan, "standing");
  const pal = await animActor(beat.actor);
  const cryFrames = pal.frames;
  const src = (beat.prop.drawn && drawings[beat.prop.drawn]) || beat.prop.picture;
  const path = beat.prop.path;
  const prop = document.createElement("img");
  prop.className = `actor prop${beat.prop.drawn && drawings[beat.prop.drawn] ? " paper" : ""}`;
  prop.src = src.startsWith("data:") ? src : await cutOut(src);
  placeActor(prop, path[0]);
  world.append(prop);
  const steps = Math.round((beat.prop.seconds ?? 2) * 24), legs = path.length - 1;
  for (let n = 1; n <= steps; n++) {
    const t = (n / steps) * legs, k = Math.min(legs - 1, Math.floor(t)), u = eased(t - k);
    const a = path[k], b = path[k + 1];
    placeActor(prop, { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
    await later(1000 / 24);
  }
  if (beat.calm) pal.frames = await cutAll(beat.calm);
  await later(beat.hold ?? 1200);
  pal.frames = cryFrames; // ...and she cries again
  swan.src = await cutOut(beat.sad);
  await later(1600);
  pal.stop();
}

// "lift" (the swan's wings): the swan takes the chick on its back and flies up and away to her nest.
async function liftHome(beat) {
  const [fly, held] = await Promise.all([cutAll(beat.flyer), cutOut(beat.held)]);
  const swan = await actor(beat.stand, beat.swan, "standing");
  const pal = await actor(beat.held, beat.actor, "pal");
  if (beat.actor.flip) pal.style.transform = "scaleX(-1)";
  pluck(880, 0, 0.12);
  const st = { ...beat.swan }, ch = { ...beat.actor };
  const glide = async (to, frames, carry) => {
    const from = { ...st };
    for (let n = 1; n <= frames; n++) {
      const t = eased(n / frames);
      st.x = from.x + (to.x - from.x) * t;
      st.y = from.y + (to.y - from.y) * t;
      swan.src = fly[Math.floor(n / 5) % fly.length];
      placeActor(swan, st);
      if (carry) placeActor(pal, { x: st.x + (beat.back?.x ?? 0) * st.size, y: st.y + ((beat.back?.y ?? -0.06) * st.size * world.clientWidth) / world.clientHeight, size: ch.size * 0.8 });
      await later(1000 / 24);
    }
  };
  await glide({ x: ch.x - 4, y: ch.y - 10 }, 24, false); // over to her...
  crack(0.4);
  await glide({ x: ch.x - 2, y: ch.y - 16 }, 10, true);   // ...she hops on its back...
  await glide({ x: ch.x + 10, y: -35 }, 40, true);         // ...and up, up to the nest
}

// ---- The flight home: from behind and above, among the migrating birds ----------------------
// "migrate": the sky scrolls past under the swan. Left/right arrows (on the screen, bottom right,
// and the keyboard's arrow keys) move it while held. Flocks ("flocks") fly ahead: the first after
// "first" seconds stays ahead the whole time, the others come right, left, right... every "every"
// seconds, for "seconds". Then the swan looks down: it has seen an island.
async function migrate(beat) {
  const [fly, look, flocks] = await Promise.all([cutAll(beat.fly), cutOut(beat.look), cutAll(beat.flocks)]);
  // the scrolling sky: three copies of the picture, every other one mirrored, so it never ends
  const sky = document.createElement("div");
  sky.className = "sky-scroll";
  for (let k = 0; k < 3; k++) { const i = new Image(); i.src = beat.picture; i.alt = ""; if (k === 1) i.style.scale = "1 -1"; sky.append(i); }
  world.append(sky);
  const swan = await actor(beat.fly[0], beat.swan, "swan");
  const st = { ...beat.swan };
  // the steering arrows
  const steer = document.createElement("div");
  steer.className = "steer";
  steer.innerHTML = `<button type="button" class="left" aria-label="Left"></button><button type="button" class="right" aria-label="Right"></button>`;
  document.querySelector(".scene").append(steer);
  let dir = 0, quiet = 0, hinted = false;
  const hold = (d) => (e) => { e.preventDefault(); dir = d; quiet = 0; };
  const letGo = () => { dir = 0; };
  for (const [b, d] of [[steer.querySelector(".left"), -1], [steer.querySelector(".right"), 1]]) {
    b.addEventListener("pointerdown", hold(d));
    b.addEventListener("pointerup", letGo);
    b.addEventListener("pointerleave", letGo);
    b.addEventListener("pointercancel", letGo);
  }
  const keyDown = (e) => { if (e.key === "ArrowLeft") { dir = -1; quiet = 0; } if (e.key === "ArrowRight") { dir = 1; quiet = 0; } };
  const keyUp = (e) => { if ((e.key === "ArrowLeft" && dir < 0) || (e.key === "ArrowRight" && dir > 0)) dir = 0; };
  addEventListener("keydown", keyDown);
  addEventListener("keyup", keyUp);
  // the flocks
  const birds = [];
  const addFlock = (k, x, fixed) => {
    const el = document.createElement("img");
    el.className = "actor flock toward"; // "toward": turned round, flying down at the swan
    el.src = flocks[k % flocks.length];
    el.alt = "";
    world.append(el);
    birds.push({ el, x, y: fixed ? 20 : -18, fixed, born: 0 });
  };
  const fps = 24, total = (beat.seconds ?? 6) * fps;
  let n = 0, scroll = 0, next = (beat.first ?? 0.7) * fps, count = 0;
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      n++;
      quiet++;
      if (!hinted && quiet > fps * 3) { hinted = true; say(beat.hint); }
      st.x = Math.min(88, Math.max(12, st.x + dir * 0.9));
      swan.src = fly[Math.floor(n / 5) % fly.length];
      placeActor(swan, { x: st.x, y: st.y + Math.sin(n / 7) * 0.7, size: st.size });
      swan.style.rotate = `${dir * 8}deg`; // a soft lean into the turn
      scroll = (scroll + world.clientHeight * 0.012) % (2 * world.clientHeight);
      sky.style.translate = `0 ${scroll - 2 * world.clientHeight}px`;
      if (n >= next && n < total - fps * 2) { // a new flock, flying toward the swan, near where it is now
        const x = Math.min(85, Math.max(15, st.x + (Math.random() - 0.5) * 34));
        addFlock(count, x, false);
        count++;
        next = n + (beat.every ?? 1) * fps;
      }
      for (const b of birds) {
        b.born++;
        b.y += beat.flockSpeed ?? 1.5; // they come at us: the swan has to fly round them
        if (b.scatter) { b.scatter++; b.el.style.opacity = String(Math.max(0, 1 - b.scatter / 12)); b.el.style.scale = `${1 + b.scatter * 0.06}`; }
        else b.el.style.opacity = String(Math.min(1, b.born / 8));
        placeActor(b.el, { x: b.x + Math.sin((n + b.x) / 9) * 0.6, y: b.y, size: 15 });
        // a bump: no harm done, the flock scatters with a soft sound and the swan wobbles
        if (!b.scatter && Math.abs(b.x - st.x) < 9 && Math.abs(b.y - st.y) < 9) {
          b.scatter = 1;
          pluck(392, 0, 0.12); pluck(330, 0.1, 0.14);
          swan.animate([{ translate: "-50% -50%" }, { translate: "-46% -50%" }, { translate: "-54% -50%" }, { translate: "-50% -50%" }], { duration: 400 });
        }
      }
      for (let k = birds.length - 1; k >= 0; k--) if (birds[k].y > 120 || birds[k].scatter > 12) { birds[k].el.remove(); birds.splice(k, 1); }
      if (n >= total) { clearInterval(timer); resolve(); }
    }, 1000 / fps);
  });
  removeEventListener("keydown", keyDown);
  removeEventListener("keyup", keyUp);
  steer.remove();
  // the swan looks down: an island below!
  swan.style.rotate = "";
  swan.src = look;
  for (const b of birds) b.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, fill: "forwards" });
  await later(1200);
}

// "island": seen from high above. The swan hovers top left; drag it along the little path to the
// island ("target", where the arrow points).
async function islandFly(beat) {
  const bg = new Image(); bg.src = beat.picture; await loaded(bg); await later(500); // the island first, then the path
  const fly = await cutAll(beat.fly);
  const swan = await actor(beat.fly[0], beat.swan, "swan");
  const stage = { swan, st: { ...beat.swan, flap: true } };
  const { st } = stage;
  // no path line and no ring: just the arrow over the island
  const W = world.clientWidth, H = world.clientHeight;
  const b = beat.target;
  const arrow = arrowAt(b.x, b.y - 14);
  let n = 0;
  const ticker = setInterval(() => {
    n++;
    if (st.flap) swan.src = fly[Math.floor(n / 5) % fly.length];
    placeActor(swan, { x: st.x, y: st.y + Math.sin(n / 7) * 0.6, size: st.size });
  }, 1000 / 24);
  await new Promise((resolve) => {
    let done = false;
    const check = () => {
      if (!done && Math.hypot(((st.x - b.x) / 100) * W, ((st.y - b.y) / 100) * H) < 0.08 * W) { done = true; drag.on = false; wait.stop(); resolve(); return false; }
    };
    const drag = dragSwan(stage, () => { wait.restart(); check(); });
    const wait = idle(beat, () => glideSwan(stage, b.x, b.y, 2200, check));
    stage.cleanup = () => drag.remove();
  });
  stage.cleanup();
  tink();
  clearInterval(ticker);
  arrow.remove();
  await later(400);
}

// "reflect": the swan from behind, by the lake with the other swans. Tap anywhere: it bends down
// softly to look at itself in the water ("bow"), smiles, and says its line ("bubble", "voice").
async function reflect(beat) {
  const [stand, bow] = await Promise.all([cutOut(beat.stand), cutOut(beat.bow)]);
  const swan = await actor(beat.stand, beat.swan, "swan");
  await new Promise((resolve) => {
    const go = () => { removeEventListener("pointerdown", go); wait.stop(); resolve(); };
    setTimeout(() => addEventListener("pointerdown", go), 300);
    const wait = idle(beat, go);
  });
  // a smooth turn: the bowing picture fades in over the standing one
  const ghost = swan.cloneNode();
  ghost.src = bow;
  world.append(ghost);
  for (let k = 1; k <= 20; k++) { const t = eased(k / 20); ghost.style.opacity = String(t); swan.style.opacity = String(1 - t); await later(1000 / 24); }
  swan.remove();
  await later(500);
  spots.append(makeBubble(beat.bubble, beat.bubbleLook));
  await say(beat.bubble.text, beat.voice);
  await later(beat.wait ?? 3000);
}

// "praise": a big scroll in the middle of the screen says what the swan's gift did, with confetti,
// and the narrator reads it. It stays a moment after the line, or until the child taps.
async function praise(text) {
  const el = document.createElement("p");
  el.className = "ask praise";
  el.textContent = text;
  const veil = document.createElement("div"); // the scene softly dims behind the scroll
  veil.className = "praise-veil";
  document.querySelector(".scene").append(veil, el);
  confetti({ x: 50, y: 45 });
  tink();
  await say(text);
  await new Promise((r) => {
    const go = () => { removeEventListener("pointerdown", go); clearTimeout(t); r(); };
    const t = setTimeout(go, 2500);
    addEventListener("pointerdown", go);
  });
  for (const e of [el, veil]) e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: "forwards" });
  await later(350);
  el.remove();
  veil.remove();
}

// the kinds where the child does something: their instruction is written at the top
const TELL = new Set(["crossing", "growDrag", "map", "tap", "taps", "cards", "drag", "fork", "neck", "dive", "traffic", "rope", "guitar", "carry", "beak", "wings", "wheat", "migrate", "island", "reflect", "zoom", "draw", "reward"]);

function after(i, to) {
  if (!to) return i + 1;
  if (to === "end") return story.beats.length;
  const j = story.beats.findIndex((b) => b.id === to);
  if (j < 0) console.warn(`story.json: no scene with the id "${to}", so the story goes on to the next scene.`);
  return j < 0 ? i + 1 : j;
}

async function play(from) {
  document.querySelectorAll(".tally, .sky, .flyer, .neck, .dive, .traffic, .arrow, .actor, .rope, .confetti, .drag-layer, .tall, .tall-view, .sky-scroll, .steer, .path-line, .drag-me").forEach((el) => el.remove()); // for "Play again"
  world.style.translate = "";
  let i = from;
  for (let played = 0; i < story.beats.length && played < 500; played++) { // 500: a safety stop for loops
    const own = story.beats[i];
    const mapAt = story.beats.findIndex((b) => b.id === (story.opening || "map"));
    document.querySelector(".back").hidden = i === 0; // no home button on the first picture
    document.querySelector(".scene").classList.toggle("still", i === 0 || !!own.still); // the first picture (and "still" beats) stay still
    toMap.hidden = !(mapAt >= 0 && i > mapAt); // only inside an animal's game
    // "like": take everything this beat doesn't say itself from another beat (e.g. the same lake)
    const beat = own.like ? { ...story.beats.find((b) => b.id === own.like), ...own } : own;
    if (world.querySelector(".sky") && beat.kind !== "pan" && beat.kind !== "grow") await leaveSky(beat);
    if (beat.kind !== "arrive") world.querySelectorAll(".flyer.lands").forEach((el) => el.remove()); // the landed swan
    if (beat.kind === "map") world.querySelectorAll(".flyer").forEach((el) => el.remove()); // no swan left on the map
    spots.querySelectorAll(".bubble").forEach((el) => el.remove());
    clearFrames();
    const coming = story.beats[i + 1]; // get the next picture ready, so it is there in time
    if (coming && typeof coming.picture === "string") new Image().src = coming.picture;
    if (world.querySelector(".extend")) { world.querySelectorAll(".extend").forEach((el) => el.remove()); world.style.translate = ""; }
    preloadFrames([...(beat.cry || []), ...(beat.watch || []), beat.waiting, beat.open, ...(beat.swallow || []), ...(beat.happy || [])].filter((p) => typeof p === "string" && /\.jpe?g$/.test(p)));
    world.querySelectorAll(".zebra, .actor:not(.pal-ghost), .rope, .drag-layer, .arrow, .confetti, .sky-scroll, .path-line, .drag-me").forEach((el) => el.remove());
    world.style.transformOrigin = beat.zoomAt || "";
    document.querySelector(".scene").classList.toggle("sea", beat.kind === "map"); // the map: open sea all around
    world.style.scale = beat.kind === "lake" ? "1" : beat.zoom ?? ""; // "zoom": closer in, around "zoomAt" (the "lake" zooms in itself)
    if (beat.helped) helped.add(beat.helped); // an ending: this animal gets its check mark on the map
    // the map, once every animal is helped: the new map with only the swans' island
    const mapDone = beat.kind === "map" && beat.finale?.map && beat.spots.every((p) => helped.has(p.id));
    const said = show(mapDone ? beat.finale.map : beat.picture, beat.say, beat.fade, beat.kind === "choose" ? beat.voice : undefined);
    const kind = beat.kind || (beat.cards ? "cards" : "listen");
    currentBeat = beat;
    instruct(null);
    if (TELL.has(kind) && !beat.label) instruct(beat.say || beat.hint);
    if (kind === "choose") { // three picture squares while the question is asked
      const card = await choose(beat);
      i = after(i, card.goto);
      continue;
    }
    if (kind === "cards" || kind === "drag" || kind === "fork") {
      const card = await (kind === "drag" ? dragCard(beat) : tapCard(beat));
      cards.replaceChildren();
      spots.replaceChildren();
      await show(card.picture, card.say);
      i = after(i, kind === "fork" ? card.goto : beat.next);
      continue;
    }
    await said; // listen first, then act
    if (kind === "tap") await tapSpot(beat);
    if (kind === "taps") await tapStages(beat);
    if (kind === "bubbles") await tapBubbles(beat);
    if (kind === "fly") await fly(beat);
    if (kind === "pan") await panUp(beat);
    if (kind === "grow") await grow(beat);
    if (kind === "street") await street(beat);
    if (kind === "crossing") await crossing(beat);
    if (kind === "growDrag") await growDrag(beat);
    if (kind === "arrive") await arrive(beat);
    if (kind === "neck") await neckGame(beat);
    if (kind === "dive") await dive(beat);
    if (kind === "traffic") await traffic(beat);
    if (kind === "deliver") await deliver(beat);
    if (kind === "rope") await ropeGame(beat);
    if (kind === "guitar") await guitarGame(beat);
    if (kind === "lake") await lakeIntro(beat);
    if (kind === "wings") await bigWings(beat);
    if (kind === "carry") await carry(beat);
    if (kind === "beak") await bigBeak(beat);
    if (kind === "wheat") await wheat(beat);
    if (kind === "wood") await woodTry(beat);
    if (kind === "descend") await descend(beat);
    if (kind === "migrate") await migrate(beat);
    if (kind === "island") await islandFly(beat);
    if (kind === "reflect") await reflect(beat);
    if (kind === "zoom") await zoomTree(beat);
    if (kind === "try") await tryProp(beat);
    if (kind === "lift") await liftHome(beat);
    if (kind === "map") {
      const place = await mapPick(beat);
      if (place.id !== "continue" && place.id !== beat.finale?.id) helped.add(place.id);
      spots.replaceChildren();
      i = after(i, place.goto || beat.next);
      continue;
    }
    if (kind === "reward") await giveTreats(beat);
    if (kind === "draw") await drawPicture(beat);
    spots.replaceChildren();
    if (beat.then) await show(null, beat.then);
    if (kind === "listen" && beat.confetti) confetti({ x: 60, y: 50 });
    if (kind === "listen" && beat.bubble) { // a character speaks in a bubble
      spots.append(makeBubble(beat.bubble, beat.bubbleLook));
      await say(beat.bubble.text, beat.voice);
    }
    if (kind === "listen" && beat.wait) await new Promise((r) => setTimeout(r, beat.wait)); // time to look
    if (beat.praise) await praise(beat.praise); // the end of a friend's game: "well done!" before the map
    i = after(i, beat.next);
  }
  // The end: the title card says "The End" (or story.json's "end"), and a button starts over.
  toMap.hidden = true;
  caption.textContent = "";
  setTitle(story.end || "The End");
  title.hidden = again.hidden = false;
}

// ?beat=choice1 jumps straight to one beat, for testing a scene.
const first = Math.max(0, story.beats.findIndex((b) => b.id === new URLSearchParams(location.search).get("beat")));
backdrop.src = story.beats[first].picture;
function mapIndex() { const m = story.beats.findIndex((b) => b.id === (story.opening || "map")); return m < 0 ? Infinity : m; }
const home = document.querySelector(".back"); // the home button: not on the very first picture (the egg)
home.hidden = first === 0;
document.querySelector(".scene").classList.toggle("still", first === 0);
// ---- Full screen: the Play button goes full screen; F1 or F turns it on and off (Esc also leaves it). The home button and "back to the
// map" load the page again, which leaves full screen, so the next tap or key goes back in.
function fullScreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: "hide" }).then(() => sessionStorage.setItem("full", "1"), () => {});
}
let leaving = false;
addEventListener("pagehide", () => { leaving = true; });
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && !leaving) sessionStorage.setItem("full", "0"); });
addEventListener("pointerdown", () => { if (sessionStorage.getItem("full") === "1") fullScreen(); });
addEventListener("keydown", (e) => {
  if (e.key !== "F1" && e.key !== "f" && e.key !== "F") { if (sessionStorage.getItem("full") === "1") fullScreen(); return; }
  e.preventDefault(); // not the browser's help page
  if (document.fullscreenElement) { sessionStorage.setItem("full", "0"); document.exitFullscreen().catch(() => {}); }
  else fullScreen();
});
for (const a of document.querySelectorAll("a.back")) a.addEventListener("click", () => { leaving = true; });
toMap.addEventListener("click", () => { leaving = true; });

start.addEventListener("click", () => { start.hidden = title.hidden = true; fullScreen(); startMusic(); play(first); });
again.addEventListener("click", () => {
  again.hidden = title.hidden = true;
  fullScreen();
  if (music) { music.currentTime = 0; startMusic(); } // a new game: the music starts over too
  setTitle(story.title);
  helped.clear();
  // the opening (egg to sky) plays only once: "Play again" starts at the map ("opening": its id).
  // Only coming into the game from the start plays it again.
  play(0); // back to the very beginning
  home.hidden = true;
});

// "back to the map" opens the map right away, without the Play button
if (coming.has("go")) start.click();
