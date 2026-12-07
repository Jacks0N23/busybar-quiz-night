/**
 * What the two displays show. The front (72x16, color) faces the players; the back (160x80, gray) faces whoever
 * sits behind the bar: the host in a duel, the player in solo.
 *
 * Every frame has the same element ids; an empty place is a transparent blank. So a change is one draw request,
 * without deleting anything in between, and the screens never blink.
 */
import type { Element } from "./bar.ts";
import { letter, secondsLeft, timeShare, winner, type Game, type Mode } from "./game.ts";
import { wrap } from "./wrap.ts";

export interface View {
  g: Game;
  now: number;
  /** The mode picked on the title screen. */
  mode: Mode;
  /** Downloaded questions waiting. */
  ready: number;
  /** Open Trivia DB is switched on in the settings. */
  online: boolean;
  /** The last download failed. */
  netError: boolean;
  /** The pause menu's highlighted item. */
  menu: number;
  /** Frames of the confetti on the final screen. */
  confetti: number;
  /** Solo: best score so far, from earlier games. */
  best: number;
}

export const MENU = ["Resume", "Skip question", "End game"];

const WHITE = "#FFFFFFFF";
const DIM = "#FFFFFF99";
const FAINT = "#FFFFFF59";
const CLEAR = "#00000000";
const YELLOW = "#FFD23FFF";
const GREEN = "#3DDC5AFF";
const RED = "#FF4B4BFF";
/** Player 1 is cyan, player 2 orange, on the front display. */
export const PLAYER = ["#35C8FFFF", "#FF8A2BFF"];
const CONFETTI = ["#FF4B4BFF", "#FFD23FFF", "#3DDC5AFF", "#35C8FFFF", "#C86BFFFF", "#FF8A2BFF"];

/** The back display's width without the status bar on its right. */
const BACK_W = 148;
/** About how wide `small` text is per letter, rounded up so wrapped lines never run off. */
const SMALL_PX = 5;

type Font = "tiny" | "small" | "bold" | "extra_large";

function text(id: string, value: string, x: number, y: number, font: Font, color: string, extra?: Record<string, unknown>): Element {
  return { id, type: "text", text: value || " ", x, y, font, color: value ? color : CLEAR, z_index: 1, ...extra };
}

function back(e: Element): Element {
  return { ...e, display: "back" };
}

/** A line that scrolls when it is wider than `width`. */
function scrolling(width: number): Record<string, unknown> {
  return { width, scroll_rate: 1200, scroll_start_delay: 1500, scroll_repeat_delay: 2500 };
}

function rect(id: string, x: number, y: number, width: number, height: number, color: string): Element {
  return {
    id,
    type: "rectangle",
    x,
    y,
    width: Math.max(1, width),
    height: Math.max(1, height),
    fill: "solid",
    fill_colors: [width < 1 || height < 1 ? CLEAR : color],
    border_width: 0,
    z_index: 0,
  };
}

function timeColor(share: number): string {
  return share > 0.5 ? GREEN : share > 0.25 ? YELLOW : RED;
}

/** "A Paris  B Rome  C Oslo" for the front's options line; ruled-out options are left out. */
function optionsLine(g: Game): string {
  if (!g.question) return "";
  const parts: string[] = [];
  g.question.options.forEach((o, i) => {
    if (!g.eliminated[i]) parts.push(`${letter(i)} ${o}`);
  });
  return parts.join("   ");
}

function rightAnswer(g: Game): string {
  return g.question ? `${letter(g.question.answer)} ${g.question.options[g.question.answer]}` : "";
}

const LEVEL = { easy: "Easy", medium: "Medium", hard: "Hard" };

// ---------------------------------------------------------------- front

interface Front {
  l1: string;
  c1: string;
  l2: string;
  c2: string;
  r1?: string;
  cr?: string;
  /** Share of the countdown left, drawn as a bar on the left edge. */
  bar?: number;
  barColor?: string;
}

function frontFor(v: View): Front {
  const g = v.g;
  const duel = g.config.mode === "duel";
  const score = `${g.scores[0]}:${g.scores[1]}`;
  switch (g.phase) {
    case "title":
      return { l1: "QUIZ NIGHT", c1: YELLOW, l2: v.mode === "duel" ? "Duel: press OK" : "Solo: press OK", c2: PLAYER[0] };
    case "question":
      return { l1: g.question ? g.question.text : "", c1: WHITE, l2: optionsLine(g), c2: YELLOW, bar: timeShare(g, v.now) };
    case "answer": {
      const p = g.answering;
      const share = timeShare(g, v.now);
      if (!duel) {
        return { l1: `Q${g.round}/${g.config.rounds}`, c1: DIM, r1: `${g.scores[0]} pts`, cr: YELLOW, l2: "Thinking...", c2: WHITE, bar: share };
      }
      const pick = g.question ? `< ${letter(g.choice)} ${g.question.options[g.choice]} >` : "";
      const head = g.tried[1 - p] ? `P${p + 1} steals!` : `P${p + 1} answers`;
      return { l1: head, c1: PLAYER[p], r1: `${secondsLeft(g, v.now)}s`, cr: DIM, l2: pick, c2: WHITE, bar: share, barColor: PLAYER[p] };
    }
    case "reveal": {
      let l1 = "Skipped";
      let c1 = DIM;
      if (g.outcome === "right") {
        l1 = duel ? `P${g.scorer + 1} +${g.gained}!` : `Right! +${g.gained}`;
        c1 = duel ? PLAYER[g.scorer] : GREEN;
      } else if (g.outcome === "wrong") {
        l1 = "Wrong!";
        c1 = RED;
      } else if (g.outcome === "timeout") {
        l1 = "Time's up";
        c1 = RED;
      }
      return { l1, c1, r1: duel ? score : `${g.scores[0]} pts`, cr: WHITE, l2: rightAnswer(g), c2: GREEN };
    }
    case "paused":
      return { l1: "PAUSED", c1: YELLOW, l2: MENU[v.menu], c2: WHITE };
    case "final": {
      if (!duel) return { l1: `${g.correct}/${g.round} right`, c1: YELLOW, r1: `${g.scores[0]}`, cr: WHITE, l2: "OK: play again", c2: DIM };
      const w = winner(g);
      return {
        l1: w < 0 ? "DRAW!" : `P${w + 1} WINS!`,
        c1: w < 0 ? YELLOW : PLAYER[w],
        r1: score,
        cr: WHITE,
        l2: "OK: play again",
        c2: DIM,
      };
    }
  }
}

/** Ten bits of confetti falling over the final screen. */
function confetti(v: View): Element[] {
  const out: Element[] = [];
  const show = v.g.phase === "final" && (v.g.config.mode === "duel" || v.g.correct * 2 >= v.g.round);
  for (let i = 0; i < 10; i++) {
    const x = (i * 29 + 5) % 70;
    const y = (i * 7 + v.confetti * (1 + (i % 3))) % 16;
    out.push(rect(`c${i}`, x, y, show ? 2 : 0, show ? 2 : 0, CONFETTI[i % CONFETTI.length]));
  }
  return out;
}

function frontElements(v: View): Element[] {
  const f = frontFor(v);
  const x = 4;
  const r1 = f.r1 || "";
  const r1Width = r1 ? r1.length * SMALL_PX + 2 : 0;
  const share = f.bar ?? 0;
  const barH = f.bar === undefined ? 0 : Math.round(16 * share);
  return [
    rect("f_bar", 0, 16 - Math.max(1, barH), 2, barH, f.barColor || timeColor(share)),
    text("f_l1", f.l1, x, 0, "small", f.c1, scrolling(72 - x - r1Width)),
    text("f_r1", r1, 71, 0, "small", f.cr || WHITE, { align: "top_right" }),
    text("f_l2", f.l2, x, 8, "small", f.c2, scrolling(72 - x)),
    ...confetti(v),
  ];
}

// ---------------------------------------------------------------- back

/** Twelve text places on the back; each screen fills some. */
type Slot = [string, number, number, Font, string, Record<string, unknown>?];

function header(v: View): Slot[] {
  const g = v.g;
  const q = g.question;
  const left = q ? `Q${g.round}/${g.config.rounds}  ${q.category}` : `Q${g.round}/${g.config.rounds}`;
  const live = g.phase === "question" || g.phase === "answer";
  const right = live ? `${secondsLeft(g, v.now)}s` : q ? `${LEVEL[q.difficulty]}` : "";
  return [
    [left, 0, 0, "small", DIM, scrolling(BACK_W - 30)],
    [right, BACK_W - 1, 0, "small", WHITE, { align: "top_right" }],
  ];
}

function titleBack(v: View): Slot[] {
  const source = !v.online
    ? "Built-in questions (online is off)"
    : v.ready > 0
      ? `${v.ready} questions from Open Trivia DB`
      : v.netError
        ? "Offline: built-in questions"
        : "Getting questions...";
  const lines: Slot[] =
    v.mode === "duel"
      ? [
          ["Two players, one buzzer each:", 0, 13, "small", WHITE],
          ["P1 = START    P2 = OK", 0, 23, "small", WHITE],
          ["Buzz in, turn the wheel to pick,", 0, 33, "small", DIM],
          ["press your button to lock it in.", 0, 42, "small", DIM],
          ["You host: the answer shows here.", 0, 52, "small", DIM],
        ]
      : [
          ["Solo: you play here, on the back.", 0, 13, "small", WHITE],
          ["Wheel: pick an answer", 0, 23, "small", DIM],
          ["OK: lock it in", 0, 32, "small", DIM],
          ["Back: pause", 0, 41, "small", DIM],
          [v.best > 0 ? `Your best: ${v.best} pts` : "", 0, 52, "small", WHITE],
        ];
  return [
    ["QUIZ NIGHT", 0, 0, "bold", WHITE],
    [`< ${v.mode === "duel" ? "Duel" : "Solo"} >`, BACK_W - 1, 1, "small", WHITE, { align: "top_right" }],
    ...lines,
    [source, 0, 63, "small", WHITE, scrolling(BACK_W)],
    ["Questions: opentdb.com, CC BY-SA 4.0", 0, 73, "tiny", FAINT],
  ];
}

/** The host's view of a duel: the right answer, the scores, what is going on. */
function hostBack(v: View): Slot[] {
  const g = v.g;
  let status = "";
  if (g.phase === "question") status = g.question ? g.question.text : "";
  else if (g.phase === "answer" && g.question) {
    const p = g.answering;
    status = `P${p + 1} ${g.tried[1 - p] ? "steals" : "answers"}: ${letter(g.choice)} ${g.question.options[g.choice]}`;
  } else if (g.phase === "reveal") {
    status =
      g.outcome === "right"
        ? `P${g.scorer + 1} is right! +${g.gained}`
        : g.outcome === "skip"
          ? "Skipped. Next question soon"
          : g.outcome === "wrong"
            ? "Nobody got it. Next question soon"
            : "Time's up. Next question soon";
  }
  const hint =
    g.phase === "question"
      ? "Read it out loud!   Back: pause"
      : g.phase === "reveal"
        ? "OK / START: next now"
        : `P${g.answering + 1} locks in with ${g.answering === 0 ? "START" : "OK"}   Back: pause`;
  return [
    ...header(v),
    ["ANSWER", 0, 11, "tiny", FAINT],
    [rightAnswer(g), 0, 17, "bold", WHITE, scrolling(BACK_W)],
    ["P1  START", 0, 31, "small", g.answering === 0 ? WHITE : DIM],
    ["P2  OK", 76, 31, "small", g.answering === 1 ? WHITE : DIM],
    [String(g.scores[0]), 0, 40, "extra_large", WHITE],
    [String(g.scores[1]), 76, 40, "extra_large", WHITE],
    [status, 0, 57, "small", WHITE, scrolling(BACK_W)],
    [hint, 0, 68, "tiny", FAINT],
  ];
}

/** Solo on the back: the question wrapped, the four options, a marker on the pick. */
function soloBack(v: View): Slot[] {
  const g = v.g;
  const q = g.question;
  if (!q) return header(v);
  const lines = wrap(q.text, BACK_W, 3, (s) => s.length * SMALL_PX);
  const slots: Slot[] = [...header(v)];
  for (let i = 0; i < 3; i++) slots.push([lines[i] || "", 0, 10 + i * 9, "small", WHITE, i === lines.length - 1 ? scrolling(BACK_W) : undefined]);
  const reveal = g.phase === "reveal";
  q.options.forEach((o, i) => {
    const picked = i === g.choice;
    let mark = picked ? ">" : "";
    let color = picked ? WHITE : DIM;
    if (reveal) {
      mark = i === q.answer ? "=" : i === g.wrongPick ? "x" : "";
      color = i === q.answer ? WHITE : FAINT;
    }
    slots.push([`${mark}`, 0, 38 + i * 9, "small", WHITE]);
    slots.push([`${letter(i)}  ${o}`, 8, 38 + i * 9, "small", color, picked && !reveal ? scrolling(BACK_W - 8) : undefined]);
  });
  return slots;
}

function pausedBack(v: View): Slot[] {
  const slots: Slot[] = [["PAUSED", 0, 0, "bold", WHITE]];
  MENU.forEach((item, i) => {
    slots.push([i === v.menu ? ">" : "", 0, 16 + i * 11, "small", WHITE]);
    slots.push([item, 8, 16 + i * 11, "small", i === v.menu ? WHITE : DIM]);
  });
  slots.push(["Wheel: choose   OK: confirm   Back: resume", 0, 60, "tiny", FAINT]);
  return slots;
}

function finalBack(v: View): Slot[] {
  const g = v.g;
  if (g.config.mode === "solo") {
    const best = Math.max(v.best, g.scores[0]);
    return [
      ["GAME OVER", 0, 0, "bold", WHITE],
      [`${g.correct} of ${g.round} right`, 0, 16, "small", WHITE],
      [String(g.scores[0]), 0, 28, "extra_large", WHITE],
      ["points", 30, 32, "small", DIM],
      [`Best streak: ${g.bestStreak}`, 0, 46, "small", DIM],
      [g.scores[0] >= best && g.scores[0] > 0 ? "New best score!" : `Best: ${best} pts`, 0, 55, "small", WHITE],
      ["OK: play again   Back: title", 0, 68, "tiny", FAINT],
    ];
  }
  const w = winner(g);
  return [
    [w < 0 ? "IT'S A DRAW" : `PLAYER ${w + 1} WINS`, 0, 0, "bold", WHITE],
    ["P1", 0, 16, "small", w === 0 ? WHITE : DIM],
    ["P2", 76, 16, "small", w === 1 ? WHITE : DIM],
    [String(g.scores[0]), 0, 26, "extra_large", w === 0 ? WHITE : DIM],
    [String(g.scores[1]), 76, 26, "extra_large", w === 1 ? WHITE : DIM],
    [g.round === 1 ? "1 question played" : `${g.round} questions played`, 0, 46, "small", DIM],
    ["OK: play again   Back: title", 0, 68, "tiny", FAINT],
  ];
}

const BACK_SLOTS = 14;

function backElements(v: View): Element[] {
  const g = v.g;
  const slots =
    g.phase === "title"
      ? titleBack(v)
      : g.phase === "paused"
        ? pausedBack(v)
        : g.phase === "final"
          ? finalBack(v)
          : g.config.mode === "duel"
            ? hostBack(v)
            : soloBack(v);
  const out: Element[] = [];
  for (let i = 0; i < BACK_SLOTS; i++) {
    const s = slots[i];
    out.push(back(s ? text(`b${i}`, s[0], s[1], s[2], s[3], s[4], s[5]) : text(`b${i}`, "", 0, 0, "small", CLEAR)));
  }
  const live = g.phase === "question" || g.phase === "answer";
  const share = live ? timeShare(g, v.now) : 0;
  out.push(back(rect("b_bar", 0, 78, Math.round(BACK_W * share), live ? 2 : 0, WHITE)));
  return out;
}

/** Both displays, as one list. */
export function frame(v: View): Element[] {
  return [...frontElements(v), ...backElements(v)];
}
