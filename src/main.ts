/**
 * Quiz Night: a pub quiz on one BUSY Bar. Questions come from Open Trivia DB (opentdb.com, CC BY-SA 4.0) or the
 * built-in pack; the game rules live in game.ts, the screens in ui.ts. This file wires them to the bar:
 * buttons, timers, downloads, sounds.
 */
import { playStock, readSettings, Screen } from "./bar.ts";
import { buzz, lock, newGame, next, pause, resume, revealOver, skip, tick, titleState, turn, type Config, type Cue, type Game, type Mode } from "./game.ts";
import { otdbUrl, packOrder, packQuestion, parseOtdb, type Question } from "./questions.ts";
import { frame, MENU, type View } from "./ui.ts";

const TAG = "quiznight";
/** Redraw rate while a countdown or the confetti runs. */
const FAST_MS = 250;
/** Otherwise: the title screen re-reads the settings at this pace. */
const SLOW_MS = 5000;
/** Open Trivia DB allows one request per 5 s from an address. */
const OTDB_GAP_MS = 5500;
const BATCH = 10;
/** Download more when fewer questions than this wait. */
const LOW_WATER = 4;
const ANSWER_MS = 10000;
const REVEAL_MS = 4500;
/** A press this soon after the reveal starts is still part of the answer, not a "next". */
const REVEAL_GUARD_MS = 800;
const CONFETTI_FRAMES = 24;

const SOUND: Record<Exclude<Cue, null>, string> = {
  buzz: "shared/volume_change.snd",
  right: "shared/calendar_event_starts.snd",
  wrong: "shared/calendar_reminder_ends.snd",
  win: "shared/calendar_event_starts.snd",
};

interface Prefs {
  mode: Mode;
  category: number;
  difficulty: string;
  rounds: number;
  seconds: number;
  online: boolean;
  sound: boolean;
}

function readPrefs(values: Record<string, unknown> | null): Prefs {
  const v = values ?? {};
  const int = (x: unknown, min: number, max: number, def: number) =>
    typeof x === "number" && isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : def;
  return {
    mode: v.mode === "solo" ? "solo" : "duel",
    category: int(Number(v.category), 0, 99, 0),
    difficulty: typeof v.difficulty === "string" ? v.difficulty : "any",
    rounds: int(v.rounds, 1, 50, 10),
    seconds: int(v.seconds, 5, 120, 20),
    online: v.online !== false,
    sound: v.sound !== false,
  };
}

function report(err: unknown): void {
  const e = err as { message?: unknown } | null;
  console.log(`${TAG}: ${String(e && e.message !== undefined ? e.message : err)}${e && (e as { stack?: unknown }).stack ? ` at ${String((e as { stack?: unknown }).stack)}` : ""}`);
}

function loadBest(): number {
  try {
    const n = Number(localStorage.getItem("best"));
    return isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function main(): void {
  const screen = new Screen(report);
  let prefs = readPrefs(null);
  let prefsText = "";
  let mode: Mode = prefs.mode;
  let g: Game = titleState(config());
  let menu = 0;
  let confetti = 0;
  let best = loadBest();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polledAt = Date.now();

  // Questions: downloaded ones first, the built-in pack when none wait.
  let queue: Question[] = [];
  let order = packOrder(Math.random);
  let packAt = 0;
  let token = "";
  let loading = false;
  let netError = false;
  let failures = 0;
  let nextRequestAt = 0;
  /** The settings the queue was downloaded for; a change empties it. */
  let filter = `${prefs.category}/${prefs.difficulty}`;

  /** Keys whose press already buzzed in: their release must not also lock in an answer. */
  const consumed: Record<string, boolean> = {};

  function config(): Config {
    return { mode, rounds: prefs.rounds, questionMs: prefs.seconds * 1000, answerMs: ANSWER_MS, revealMs: REVEAL_MS };
  }

  function takeQuestion(): Question {
    const q = queue.shift();
    if (q) return q;
    if (packAt >= order.length) {
      order = packOrder(Math.random);
      packAt = 0;
    }
    return packQuestion(order[packAt++], Math.random);
  }

  async function download(): Promise<void> {
    loading = true;
    try {
      if (!token && queue.length >= LOW_WATER) {
        // A session token keeps later batches from repeating questions. Asked for once the first batch is in,
        // so the first game does not wait for it.
        const res = await fetch("https://opentdb.com/api_token.php?command=request");
        const body = (await res.json()) as { response_code?: unknown; token?: unknown };
        if (body.response_code === 0 && typeof body.token === "string") token = body.token;
        return;
      }
      const wanted = filter;
      const res = await fetch(otdbUrl(BATCH, prefs.category, prefs.difficulty, token));
      const batch = parseOtdb(await res.json(), Math.random);
      netError = false;
      failures = 0;
      if (batch.code === 0) {
        if (wanted === filter) queue = queue.concat(batch.questions);
      } else if (batch.code === 3 || batch.code === 4) {
        // The token expired or ran out of questions: start a new one.
        token = "";
      } else if (batch.code === 1) {
        // Not enough questions for this category and difficulty: use the pack, try again in a minute.
        nextRequestAt = Date.now() + 60000;
      }
      console.log(`${TAG}: otdb code ${batch.code}, ${queue.length} questions ready`);
    } catch (err) {
      netError = true;
      failures++;
      report(err);
    } finally {
      loading = false;
      const backoff = failures > 0 ? Math.min(120000, 5000 * Math.pow(2, failures)) : OTDB_GAP_MS;
      nextRequestAt = Math.max(nextRequestAt, Date.now() + backoff);
      show();
    }
  }

  function refill(now: number): void {
    if (!prefs.online || loading || stopped || now < nextRequestAt) return;
    if (queue.length >= LOW_WATER && token) return;
    void download();
  }

  async function pollSettings(): Promise<void> {
    const values = await readSettings();
    if (!values || stopped) return;
    const text = JSON.stringify(values);
    if (text === prefsText) return;
    const first = prefsText === "";
    prefsText = text;
    prefs = readPrefs(values);
    if (first || g.phase === "title") mode = prefs.mode;
    const f = `${prefs.category}/${prefs.difficulty}`;
    if (f !== filter) {
      filter = f;
      queue = [];
    }
    if (g.phase === "title") g = titleState(config());
    show();
  }

  function view(now: number): View {
    return { g, now, mode, ready: queue.length, online: prefs.online, netError, menu, confetti, best };
  }

  function show(): void {
    if (!stopped) screen.show(frame(view(Date.now())));
  }

  /** Plays the step's sound once and draws. */
  function settle(): void {
    const cue = g.cue;
    if (cue) {
      g = { ...g, cue: null };
      if (prefs.sound) void playStock(SOUND[cue]).catch(report);
    }
    if (g.phase === "final" && g.config.mode === "solo" && g.scores[0] > best) {
      best = g.scores[0];
      try {
        localStorage.setItem("best", String(best));
      } catch (err) {
        report(err);
      }
    }
    show();
  }

  function fast(): boolean {
    return g.phase === "question" || g.phase === "answer" || g.phase === "reveal" || (g.phase === "final" && confetti < CONFETTI_FRAMES);
  }

  function loop(): void {
    timer = undefined;
    if (stopped) return;
    const now = Date.now();
    g = tick(g, now);
    if (revealOver(g, now)) g = next(g, now, takeQuestion());
    if (g.phase === "final" && confetti < CONFETTI_FRAMES) confetti++;
    settle();
    if (g.phase === "title" && now - polledAt >= SLOW_MS - 500) {
      polledAt = now;
      void pollSettings().catch(report);
    }
    refill(now);
    timer = setTimeout(loop, fast() ? FAST_MS : SLOW_MS);
  }

  /** Runs the loop now, after an input changed the state. */
  function wake(): void {
    if (timer !== undefined) clearTimeout(timer);
    loop();
  }

  function startGame(): void {
    menu = 0;
    confetti = 0;
    g = newGame(config(), Date.now(), takeQuestion());
  }

  function quit(): void {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    screen.close();
    setTimeout(unbind, 0);
  }

  function onBack(): void {
    const now = Date.now();
    if (g.phase === "title") return quit();
    if (g.phase === "paused") g = resume(g, now);
    else if (g.phase === "final") g = titleState(config());
    else {
      menu = 0;
      g = pause(g, now);
    }
    wake();
  }

  function onWheel(delta: number): void {
    if (g.phase === "title") mode = mode === "duel" ? "solo" : "duel";
    else if (g.phase === "paused") menu = (menu + (delta > 0 ? 1 : MENU.length - 1)) % MENU.length;
    else g = turn(g, delta);
    wake();
  }

  /** A button goes down: in a duel's open question that is the buzzer, and speed counts. */
  function onPress(player: number, key: string): void {
    if (g.phase !== "question") return;
    const after = buzz(g, player, Date.now());
    if (after === g) return;
    consumed[key] = true;
    g = after;
    wake();
  }

  /** A button is pressed and released: lock in, confirm, start, next. */
  function onShort(player: number): void {
    const now = Date.now();
    switch (g.phase) {
      case "title":
        startGame();
        break;
      case "answer":
        g = lock(g, g.config.mode === "solo" ? 0 : player, now);
        break;
      case "reveal":
        if (now - (g.deadline - g.config.revealMs) >= REVEAL_GUARD_MS) g = next(g, now, takeQuestion());
        break;
      case "paused":
        if (menu === 0) g = resume(g, now);
        else if (menu === 1) g = skip(resume(g, now), now);
        else g = { ...resume(g, now), phase: "final", question: null, cue: "win" };
        if (g.phase === "final") confetti = 0;
        break;
      case "final":
        startGame();
        break;
      default:
        return;
    }
    wake();
  }

  const unbind = listen("input", (event) => {
    if (stopped) return;
    try {
      if (event.key === "encoder") return onWheel(event.delta);
      const key = event.key;
      const action = event.action;
      if (key === "back") {
        if (action !== "short") return;
        // Firmware 1.3.1 wipes the app's screen on a short Back: draw everything again.
        screen.reset();
        return onBack();
      }
      const player = key === "start" ? 0 : 1;
      if (action === "press") {
        consumed[key] = false;
        return onPress(player, key);
      }
      if (action === "short" && !consumed[key]) onShort(player);
    } catch (err) {
      report(err);
    }
  });

  void pollSettings()
    .catch(report)
    .then(() => {
      if (!stopped) wake();
    });
  show();
}

main();
