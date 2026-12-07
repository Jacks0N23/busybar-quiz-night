import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeField, percentDecode, toAscii } from "../src/decode.ts";
import { makeQuestion, otdbUrl, packOrder, packQuestion, PACK_SIZE, parseOtdb, pointsFor, shortCategory, shuffle } from "../src/questions.ts";
import { buzz, lock, newGame, next, pause, resume, revealOver, secondsLeft, skip, tick, timeShare, turn, winner, type Config } from "../src/game.ts";
import { wrap } from "../src/wrap.ts";

/** A seeded random, so shuffles repeat. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// --- decoding ---

test("url3986 fields decode to ASCII", () => {
  assert.equal(decodeField("What%20is%20%22Pok%C3%A9mon%22%3F"), 'What is "Pokemon"?');
  assert.equal(decodeField("Bj%C3%B6rk%20%E2%80%93%20Hom%C3%B3genic"), "Bjork - Homogenic");
  assert.equal(decodeField("Stra%C3%9Fe"), "Strasse");
  assert.equal(decodeField("%E2%80%9CQuote%E2%80%9D%E2%80%A6"), '"Quote"...');
  assert.equal(decodeField("%C5%81%C3%B3d%C5%BA"), "Lodz");
  assert.equal(decodeField(42), "");
});

test("broken percent-encoding never throws", () => {
  assert.equal(percentDecode("100%"), "100%");
  assert.equal(percentDecode("50%zz"), "50%zz");
  assert.equal(toAscii(percentDecode("%C3")), "?");
  assert.equal(toAscii(percentDecode("a%F0%9F%98%80b")), "a?b");
});

test("toAscii keeps ASCII and squeezes spaces", () => {
  assert.equal(toAscii("  A  b\tc \n"), "A b c");
  assert.equal(toAscii("π r²"), "pi r2");
  assert.equal(toAscii("中"), "?");
  // Every Latin Extended-A letter maps to one ASCII letter.
  for (let c = 0x100; c <= 0x17f; c++) assert.match(toAscii(String.fromCharCode(c)), /^[A-Za-z]{1,2}$/);
  for (let c = 0xc0; c <= 0xff; c++) assert.match(toAscii(String.fromCharCode(c)), /^[ -~]+$/);
});

// --- questions ---

test("parseOtdb reads questions and skips broken ones", () => {
  const body = {
    response_code: 0,
    results: [
      {
        type: "multiple",
        difficulty: "medium",
        category: "Entertainment%3A%20Video%20Games",
        question: "Which%20is%20a%20plumber%3F",
        correct_answer: "Mario",
        incorrect_answers: ["Link", "Kirby", "Samus"],
      },
      { type: "boolean", difficulty: "easy", category: "Science", question: "Sky%20is%20blue", correct_answer: "False", incorrect_answers: ["True"] },
      { question: "No answers" },
      null,
    ],
  };
  const batch = parseOtdb(body, seeded(1));
  assert.equal(batch.code, 0);
  assert.equal(batch.questions.length, 2);
  const [a, b] = batch.questions;
  assert.equal(a.category, "Video Games");
  assert.equal(a.difficulty, "medium");
  assert.equal(a.options.length, 4);
  assert.equal(a.options[a.answer], "Mario");
  assert.deepEqual(b.options, ["True", "False"]);
  assert.equal(b.answer, 1);
});

test("parseOtdb survives junk", () => {
  assert.deepEqual(parseOtdb(null, seeded(1)), { code: -1, questions: [] });
  assert.deepEqual(parseOtdb({ response_code: 5, results: [] }, seeded(1)), { code: 5, questions: [] });
  assert.deepEqual(parseOtdb("oops", seeded(1)).questions, []);
});

test("otdbUrl adds only the filters that are set", () => {
  assert.equal(otdbUrl(15, 0, "any", ""), "https://opentdb.com/api.php?amount=15&encode=url3986");
  assert.equal(otdbUrl(10, 18, "hard", "a b"), "https://opentdb.com/api.php?amount=10&encode=url3986&category=18&difficulty=hard&token=a%20b");
});

test("shuffle keeps every item", () => {
  const out = shuffle([1, 2, 3, 4, 5], seeded(7));
  assert.deepEqual(out.slice().sort(), [1, 2, 3, 4, 5]);
});

test("the built-in pack is valid ASCII with a right answer each", () => {
  const order = packOrder(seeded(3));
  assert.equal(order.length, PACK_SIZE);
  assert.ok(PACK_SIZE >= 40);
  for (let i = 0; i < PACK_SIZE; i++) {
    const q = packQuestion(i, seeded(i));
    assert.ok(q.answer >= 0 && q.answer < q.options.length, q.text);
    assert.equal(new Set(q.options).size, q.options.length, q.text);
    assert.equal(toAscii(q.text), q.text);
    for (const o of q.options) assert.equal(toAscii(o), o);
  }
});

test("points and categories", () => {
  assert.equal(pointsFor("easy"), 1);
  assert.equal(pointsFor("medium"), 2);
  assert.equal(pointsFor("hard"), 3);
  assert.equal(shortCategory("Science: Computers"), "Computers");
  assert.equal(shortCategory(""), "Trivia");
});

// --- the game ---

const DUEL: Config = { mode: "duel", rounds: 2, questionMs: 20000, answerMs: 10000, revealMs: 4000 };
const SOLO: Config = { ...DUEL, mode: "solo" };

function q(answerIndex = 1) {
  const options = ["A", "B", "C", "D"];
  return { ...makeQuestion("General", "medium", "Q?", options[answerIndex], options.filter((_, i) => i !== answerIndex), () => 0)! };
}

test("a duel: buzz, pick, score", () => {
  const question = q();
  let g = newGame(DUEL, 0, question);
  assert.equal(g.phase, "question");
  assert.equal(g.round, 1);
  g = buzz(g, 1, 1000);
  assert.equal(g.phase, "answer");
  assert.equal(g.answering, 1);
  assert.equal(g.cue, "buzz");
  // The other buzzer is closed now.
  assert.equal(buzz(g, 0, 1100), g);
  // Player 1's button cannot lock in player 2's answer.
  assert.equal(lock(g, 0, 1200), g);
  while (g.choice !== question.answer) g = turn(g, 1);
  g = lock(g, 1, 2000);
  assert.equal(g.phase, "reveal");
  assert.equal(g.outcome, "right");
  assert.deepEqual(g.scores, [0, 2]);
  assert.equal(g.cue, "right");
});

test("a wrong answer lets the other player steal, with that option ruled out", () => {
  const question = q(2);
  let g = buzz(newGame(DUEL, 0, question), 0, 500);
  const wrong = g.choice === question.answer ? 1 : g.choice;
  while (g.choice !== wrong) g = turn(g, 1);
  g = lock(g, 0, 1000);
  assert.equal(g.phase, "answer");
  assert.equal(g.answering, 1);
  assert.equal(g.cue, "wrong");
  assert.equal(g.eliminated[wrong], true);
  // The wheel skips the ruled-out option.
  for (let k = 0; k < 8; k++) {
    g = turn(g, k % 3 === 0 ? -1 : 1);
    assert.notEqual(g.choice, wrong);
  }
  // The steal times out: the answer is revealed, nobody scores.
  g = tick(g, 1000 + DUEL.answerMs);
  assert.equal(g.phase, "reveal");
  assert.equal(g.outcome, "timeout");
  assert.deepEqual(g.scores, [0, 0]);
});

test("nobody buzzes: timeout, then the next question, then the final", () => {
  let g = newGame(DUEL, 0, q());
  assert.equal(tick(g, 19999), g);
  g = tick(g, 20000);
  assert.equal(g.outcome, "timeout");
  assert.equal(revealOver(g, 23999), false);
  assert.equal(revealOver(g, 24000), true);
  g = next(g, 24000, q());
  assert.equal(g.phase, "question");
  assert.equal(g.round, 2);
  g = skip(g, 25000);
  assert.equal(g.outcome, "skip");
  g = next(g, 30000, q());
  assert.equal(g.phase, "final");
  assert.equal(g.cue, "win");
  assert.equal(winner(g), -1);
});

test("pause keeps the time left", () => {
  let g = newGame(DUEL, 0, q());
  g = pause(g, 5000);
  assert.equal(g.phase, "paused");
  assert.equal(secondsLeft(g, 60000), 15);
  assert.equal(tick(g, 60000), g);
  g = resume(g, 60000);
  assert.equal(g.phase, "question");
  assert.equal(g.deadline, 75000);
  assert.equal(timeShare(g, 67500), 0.375);
});

test("solo: straight to the options, streaks", () => {
  const question = q(0);
  let g = newGame(SOLO, 0, question);
  assert.equal(g.phase, "answer");
  assert.equal(g.answering, 0);
  // Player 2 does not exist in solo.
  assert.equal(buzz(g, 1, 10), g);
  while (g.choice !== question.answer) g = turn(g, 1);
  g = lock(g, 0, 100);
  assert.equal(g.outcome, "right");
  assert.equal(g.streak, 1);
  g = next(g, 5000, question);
  while (g.choice === question.answer) g = turn(g, 1);
  g = lock(g, 0, 6000);
  assert.equal(g.outcome, "wrong");
  assert.equal(g.streak, 0);
  assert.equal(g.bestStreak, 1);
  assert.equal(g.correct, 1);
  assert.equal(next(g, 9000, q()).phase, "final");
});

// --- wrapping ---

test("wrap fills lines and leaves the rest on the last", () => {
  const w = (s: string) => s.length * 6;
  assert.deepEqual(wrap("one two three four", 48, 3, w), ["one two", "three", "four"]);
  assert.deepEqual(wrap("one two three four five six", 48, 2, w), ["one two", "three four five six"]);
  assert.deepEqual(wrap("abcdefghijkl", 36, 3, w), ["abcdef", "ghijkl"]);
  assert.deepEqual(wrap("", 36, 3, w), []);
});
