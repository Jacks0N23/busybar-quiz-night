/**
 * The game itself: phases, buzzers, steals, timers and scores. Every function takes the state and the time and
 * returns the next state, so the whole game runs in the Node tests without a bar.
 */
import { pointsFor, type Question } from "./questions.ts";

export type Mode = "duel" | "solo";

/**
 * - `question`: duel only, the question is up and the buzzers are open.
 * - `answer`: a player picks an option with the wheel and locks it in.
 * - `reveal`: the right answer is shown for a moment.
 */
export type Phase = "title" | "question" | "answer" | "reveal" | "paused" | "final";
export type Outcome = "right" | "wrong" | "timeout" | "skip";
/** A sound to play once, set by the step that caused it. */
export type Cue = "buzz" | "right" | "wrong" | "win" | null;

export interface Config {
  mode: Mode;
  rounds: number;
  /** Duel: how long the buzzers stay open. Solo: time to answer. */
  questionMs: number;
  /** Duel: time to pick an option after buzzing in. */
  answerMs: number;
  /** How long the right answer stays up before the next question. */
  revealMs: number;
}

export interface Game {
  config: Config;
  phase: Phase;
  /** The question number, from 1. */
  round: number;
  /** Points of player 1 and player 2 (solo uses the first). */
  scores: number[];
  question: Question | null;
  /** The player picking an option, or -1. */
  answering: number;
  /** Players who already answered this question. */
  tried: boolean[];
  /** Options a wrong answer ruled out. */
  eliminated: boolean[];
  /** The option under the wheel. */
  choice: number;
  /** When the running countdown ends, in ms. */
  deadline: number;
  /** How long the running countdown is, for the timer bar. */
  limitMs: number;
  outcome: Outcome | null;
  /** The option a wrong answer picked, shown on the reveal; -1 if none. */
  wrongPick: number;
  /** Who scored on this question, or -1. */
  scorer: number;
  gained: number;
  /** Solo: right answers in a row, and the longest run of this game. */
  streak: number;
  bestStreak: number;
  /** Solo: questions answered right. */
  correct: number;
  pausedFrom: { phase: Phase; left: number } | null;
  cue: Cue;
}

export function titleState(config: Config): Game {
  return {
    config,
    phase: "title",
    round: 0,
    scores: [0, 0],
    question: null,
    answering: -1,
    tried: [false, false],
    eliminated: [],
    choice: 0,
    deadline: 0,
    limitMs: 1,
    outcome: null,
    wrongPick: -1,
    scorer: -1,
    gained: 0,
    streak: 0,
    bestStreak: 0,
    correct: 0,
    pausedFrom: null,
    cue: null,
  };
}

function players(g: Game): number {
  return g.config.mode === "duel" ? 2 : 1;
}

/** The first option at or after `from`, going by `step`, that is not ruled out. */
function openOption(g: Game, from: number, step: number): number {
  const n = g.question ? g.question.options.length : 0;
  for (let k = 0; k < n; k++) {
    const i = (((from + k * step) % n) + n) % n;
    if (!g.eliminated[i]) return i;
  }
  return 0;
}

/** Puts a question up: open buzzers in a duel, straight to the options in solo. */
function ask(g: Game, now: number, q: Question): Game {
  const solo = g.config.mode === "solo";
  return {
    ...g,
    phase: solo ? "answer" : "question",
    question: q,
    answering: solo ? 0 : -1,
    tried: [false, false],
    eliminated: q.options.map(() => false),
    choice: 0,
    deadline: now + g.config.questionMs,
    limitMs: g.config.questionMs,
    outcome: null,
    wrongPick: -1,
    scorer: -1,
    gained: 0,
    pausedFrom: null,
    cue: null,
  };
}

/** A new game from the title screen. */
export function newGame(config: Config, now: number, q: Question): Game {
  return ask({ ...titleState(config), round: 1 }, now, q);
}

/** A player hits their buzzer. Ignored unless the buzzers are open and the player has not answered yet. */
export function buzz(g: Game, player: number, now: number): Game {
  if (g.phase !== "question" || player >= players(g) || g.tried[player]) return g;
  return {
    ...g,
    phase: "answer",
    answering: player,
    choice: openOption(g, 0, 1),
    deadline: now + g.config.answerMs,
    limitMs: g.config.answerMs,
    cue: "buzz",
  };
}

/** The wheel moves the pick, skipping options already ruled out. */
export function turn(g: Game, delta: number): Game {
  if (g.phase !== "answer" || !g.question) return g;
  const step = delta < 0 ? -1 : 1;
  return { ...g, choice: openOption(g, g.choice + step, step), cue: null };
}

function reveal(g: Game, now: number, outcome: Outcome, cue: Cue): Game {
  return {
    ...g,
    phase: "reveal",
    outcome,
    answering: -1,
    deadline: now + g.config.revealMs,
    limitMs: g.config.revealMs,
    streak: outcome === "right" ? g.streak : 0,
    cue,
  };
}

/** A miss (a wrong pick, or time ran out): the other player may steal, otherwise the answer is revealed. */
function miss(g: Game, now: number, picked: number): Game {
  const p = g.answering;
  const tried = g.tried.slice();
  tried[p] = true;
  const eliminated = g.eliminated.slice();
  if (picked >= 0) eliminated[picked] = true;
  const next: Game = { ...g, tried, eliminated, wrongPick: picked >= 0 ? picked : g.wrongPick };
  const other = 1 - p;
  if (players(g) === 2 && !tried[other]) {
    return {
      ...next,
      phase: "answer",
      answering: other,
      choice: openOption(next, 0, 1),
      deadline: now + g.config.answerMs,
      limitMs: g.config.answerMs,
      cue: "wrong",
    };
  }
  return reveal(next, now, picked >= 0 ? "wrong" : "timeout", "wrong");
}

/** The answering player locks in the option under the wheel. Another player's button does nothing. */
export function lock(g: Game, player: number, now: number): Game {
  if (g.phase !== "answer" || player !== g.answering || !g.question) return g;
  if (g.choice !== g.question.answer) return miss(g, now, g.choice);
  const gained = pointsFor(g.question.difficulty);
  const scores = g.scores.slice();
  scores[player] += gained;
  const streak = g.streak + 1;
  return {
    ...reveal(g, now, "right", "right"),
    scores,
    scorer: player,
    gained,
    streak,
    bestStreak: Math.max(g.bestStreak, streak),
    correct: g.correct + 1,
  };
}

/** The host skips the question: the answer is shown, nobody scores. */
export function skip(g: Game, now: number): Game {
  if (g.phase !== "question" && g.phase !== "answer") return g;
  return reveal(g, now, "skip", null);
}

/** Time passes: a countdown that ran out ends the buzzers or the answer. */
export function tick(g: Game, now: number): Game {
  if (now < g.deadline) return g;
  if (g.phase === "question") return reveal(g, now, "timeout", "wrong");
  if (g.phase === "answer") return miss(g, now, -1);
  return g;
}

/** True when the reveal is over and the next question should come. */
export function revealOver(g: Game, now: number): boolean {
  return g.phase === "reveal" && now >= g.deadline;
}

/** The next question, or the final screen after the last round. */
export function next(g: Game, now: number, q: Question): Game {
  if (g.phase !== "reveal") return g;
  if (g.round >= g.config.rounds) return { ...g, phase: "final", question: null, cue: "win" };
  return ask({ ...g, round: g.round + 1 }, now, q);
}

export function pause(g: Game, now: number): Game {
  if (g.phase !== "question" && g.phase !== "answer" && g.phase !== "reveal") return g;
  return { ...g, phase: "paused", pausedFrom: { phase: g.phase, left: Math.max(0, g.deadline - now) }, cue: null };
}

export function resume(g: Game, now: number): Game {
  if (g.phase !== "paused" || !g.pausedFrom) return g;
  return { ...g, phase: g.pausedFrom.phase, deadline: now + g.pausedFrom.left, pausedFrom: null, cue: null };
}

/** Seconds left on the running countdown, rounded up. */
export function secondsLeft(g: Game, now: number): number {
  const left = g.phase === "paused" && g.pausedFrom ? g.pausedFrom.left : g.deadline - now;
  return Math.max(0, Math.ceil(left / 1000));
}

/** Share of the countdown left, 0..1. */
export function timeShare(g: Game, now: number): number {
  const left = g.phase === "paused" && g.pausedFrom ? g.pausedFrom.left : g.deadline - now;
  return Math.max(0, Math.min(1, left / g.limitMs));
}

/** The duel's winner: 0, 1, or -1 for a draw. */
export function winner(g: Game): number {
  if (g.scores[0] === g.scores[1]) return -1;
  return g.scores[0] > g.scores[1] ? 0 : 1;
}

/** The letter of an option: A, B, C, D. */
export function letter(i: number): string {
  return String.fromCharCode(65 + i);
}
