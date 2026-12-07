/**
 * Questions: reading Open Trivia DB's answer, shuffling the options, and the built-in pack for play without a network.
 * Pure: no API of the bar here, so it runs in the Node tests too.
 */
import { decodeField } from "./decode.ts";

export type Difficulty = "easy" | "medium" | "hard";

export interface Question {
  category: string;
  difficulty: Difficulty;
  text: string;
  /** The options in the order they are shown. */
  options: string[];
  /** Index of the right option in `options`. */
  answer: number;
}

/** A random number in [0, 1). Math.random in the app, a seeded one in the tests. */
export type Random = () => number;

/** Fisher-Yates, on a copy. */
export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

/**
 * One question from its parts. True/false questions keep "True" first, as players expect;
 * other options are shuffled.
 */
export function makeQuestion(
  category: string,
  difficulty: string,
  text: string,
  correct: string,
  wrong: string[],
  random: Random,
): Question | null {
  if (!text || !correct || wrong.length === 0 || wrong.some((w) => !w)) return null;
  const level: Difficulty = difficulty === "hard" || difficulty === "medium" ? difficulty : "easy";
  const isBool = wrong.length === 1 && (correct === "True" || correct === "False");
  const options = isBool ? ["True", "False"] : shuffle([correct, ...wrong], random);
  return { category: shortCategory(category), difficulty: level, text, options, answer: options.indexOf(correct) };
}

/** "Entertainment: Video Games" reads as "Video Games"; the screen is small. */
export function shortCategory(category: string): string {
  const colon = category.indexOf(":");
  return (colon >= 0 ? category.slice(colon + 1) : category).trim() || "Trivia";
}

/** What `GET /api.php` answered, read field by field. */
export interface OtdbBatch {
  /** 0 ok, 1 not enough questions, 2 bad parameter, 3 unknown token, 4 token used up, 5 too many requests. */
  code: number;
  questions: Question[];
}

/** Reads an `encode=url3986` answer of Open Trivia DB. Anything malformed is skipped, never thrown. */
export function parseOtdb(body: unknown, random: Random): OtdbBatch {
  const data = body as { response_code?: unknown; results?: unknown } | null;
  const code = data && typeof data.response_code === "number" ? data.response_code : -1;
  const questions: Question[] = [];
  const results = data && Array.isArray(data.results) ? data.results : [];
  for (const item of results as Record<string, unknown>[]) {
    if (!item || typeof item !== "object") continue;
    const wrongRaw = Array.isArray(item.incorrect_answers) ? item.incorrect_answers : [];
    const q = makeQuestion(
      decodeField(item.category),
      decodeField(item.difficulty),
      decodeField(item.question),
      decodeField(item.correct_answer),
      wrongRaw.map(decodeField),
      random,
    );
    if (q) questions.push(q);
  }
  return { code, questions };
}

/** The address of one batch. `category` 0 and `difficulty` "any" leave the filter out. */
export function otdbUrl(amount: number, category: number, difficulty: string, token: string): string {
  let url = `https://opentdb.com/api.php?amount=${amount}&encode=url3986`;
  if (category > 0) url += `&category=${category}`;
  if (difficulty === "easy" || difficulty === "medium" || difficulty === "hard") url += `&difficulty=${difficulty}`;
  if (token) url += `&token=${encodeURIComponent(token)}`;
  return url;
}

/** Points for a right answer. */
export function pointsFor(difficulty: Difficulty): number {
  return difficulty === "hard" ? 3 : difficulty === "medium" ? 2 : 1;
}

/**
 * The built-in pack: written for this app, used when there is no network or Open Trivia DB does not answer.
 * Each entry: category, difficulty (e/m/h), question, right answer, wrong answers ("T"/"F" for true or false).
 */
const PACK: string[][] = [
  ["Science", "e", "What gas do plants take in from the air to make food?", "Carbon dioxide", "Oxygen", "Nitrogen", "Helium"],
  ["Science", "e", "Water boils at 100 degrees Celsius at sea level.", "T"],
  ["Science", "m", "What is the chemical symbol for gold?", "Au", "Ag", "Gd", "Go"],
  ["Science", "m", "Which planet has the shortest year?", "Mercury", "Venus", "Mars", "Earth"],
  ["Science", "h", "How many bones does an adult human have?", "206", "196", "212", "228"],
  ["Science", "m", "Sound travels faster in air than in water.", "F"],
  ["Science", "e", "Which element has the atomic number 1?", "Hydrogen", "Helium", "Lithium", "Carbon"],
  ["Science", "e", "What is the largest planet in the Solar System?", "Jupiter", "Saturn", "Neptune", "Earth"],
  ["Geography", "e", "What is the capital of Japan?", "Tokyo", "Kyoto", "Osaka", "Seoul"],
  ["Geography", "e", "Which ocean is the largest?", "Pacific", "Atlantic", "Indian", "Arctic"],
  ["Geography", "m", "Which river flows through Cairo?", "Nile", "Tigris", "Niger", "Congo"],
  ["Geography", "m", "Australia is wider than the Moon.", "T"],
  ["Geography", "m", "What is the capital of Canada?", "Ottawa", "Toronto", "Montreal", "Vancouver"],
  ["Geography", "m", "In which country is Machu Picchu?", "Peru", "Chile", "Mexico", "Bolivia"],
  ["Geography", "h", "Which country has the most time zones, counting its territories?", "France", "Russia", "USA", "China"],
  ["Geography", "e", "Which continent is Kenya in?", "Africa", "Asia", "South America", "Oceania"],
  ["History", "e", "Who was the first person to walk on the Moon?", "Neil Armstrong", "Buzz Aldrin", "Yuri Gagarin", "John Glenn"],
  ["History", "m", "In which year did the Berlin Wall fall?", "1989", "1991", "1985", "1979"],
  ["General", "m", "The Great Wall of China can be seen from the Moon with the naked eye.", "F"],
  ["History", "h", "Which wonder of the ancient world stood in Alexandria?", "The Lighthouse", "The Colossus", "The Hanging Gardens", "The Temple of Artemis"],
  ["History", "e", "Which ship sank on its first voyage in 1912?", "Titanic", "Lusitania", "Britannic", "Mayflower"],
  ["History", "h", "Who wrote the first published computer algorithm?", "Ada Lovelace", "Alan Turing", "Grace Hopper", "Charles Babbage"],
  ["Computers", "e", "What does CPU stand for?", "Central Processing Unit", "Computer Power Unit", "Central Program Utility", "Core Processing Unit"],
  ["Computers", "e", "How many bits are in a byte?", "8", "4", "16", "10"],
  ["Computers", "m", "What does the M in HTML stand for?", "Markup", "Machine", "Media", "Module"],
  ["Computers", "h", "Binary 1010 is which decimal number?", "10", "12", "8", "5"],
  ["Computers", "e", "Which company makes the iPhone?", "Apple", "Samsung", "Google", "Nokia"],
  ["Computers", "m", "Which HTTP status code means Not Found?", "404", "500", "301", "403"],
  ["Animals", "e", "What is the fastest land animal?", "Cheetah", "Lion", "Pronghorn", "Greyhound"],
  ["Animals", "e", "A spider has eight legs.", "T"],
  ["Animals", "m", "What is a group of crows called?", "A murder", "A pride", "A pod", "A gaggle"],
  ["Animals", "m", "Which mammal can truly fly?", "Bat", "Flying squirrel", "Sugar glider", "Colugo"],
  ["Animals", "h", "How many hearts does an octopus have?", "3", "1", "2", "4"],
  ["Animals", "m", "Penguins live in the Arctic.", "F"],
  ["Sports", "e", "How many players does a football (soccer) team have on the field?", "11", "10", "9", "12"],
  ["Sports", "m", "In which sport is the term love used for zero?", "Tennis", "Golf", "Cricket", "Bowling"],
  ["Sports", "e", "How many rings are on the Olympic flag?", "5", "4", "6", "7"],
  ["Sports", "h", "How long is a marathon, in kilometres, rounded?", "42", "40", "26", "50"],
  ["Music", "e", "How many strings does a standard guitar have?", "6", "4", "5", "7"],
  ["Music", "m", "How many keys does a standard piano have?", "88", "76", "61", "92"],
  ["Music", "m", "Which composer kept writing music after he lost his hearing?", "Beethoven", "Mozart", "Bach", "Chopin"],
  ["Film", "e", "In The Wizard of Oz, what color is the brick road?", "Yellow", "Red", "Gold", "Green"],
  ["Film", "e", "What is the name of the toy cowboy in Toy Story?", "Woody", "Buzz", "Jessie", "Rex"],
  ["General", "e", "How many days are in a leap year?", "366", "365", "364", "367"],
  ["General", "e", "What color do you get by mixing blue and yellow?", "Green", "Purple", "Orange", "Brown"],
  ["General", "m", "How many sides does a hexagon have?", "6", "5", "7", "8"],
  ["General", "m", "A tomato is botanically a fruit.", "T"],
  ["General", "h", "What is the only letter that does not appear in any US state name?", "Q", "Z", "X", "J"],
  ["General", "m", "Which is the smallest prime number?", "2", "1", "3", "0"],
  ["General", "h", "How many minutes are in a full week?", "10080", "8640", "10800", "9600"],
];

const LEVEL: Record<string, Difficulty> = { e: "easy", m: "medium", h: "hard" };

/** Number of questions in the built-in pack. */
export const PACK_SIZE = PACK.length;

/** The built-in question at `index`, its options shuffled. */
export function packQuestion(index: number, random: Random): Question {
  const row = PACK[((index % PACK.length) + PACK.length) % PACK.length];
  const [category, level, text, correct, ...wrong] = row;
  const bool = correct === "T" || correct === "F";
  const right = bool ? (correct === "T" ? "True" : "False") : correct;
  const others = bool ? [right === "True" ? "False" : "True"] : wrong;
  return makeQuestion(category, LEVEL[level], text, right, others, random) as Question;
}

/** A shuffled order of the pack, so a game does not start with the same question every time. */
export function packOrder(random: Random): number[] {
  const order: number[] = [];
  for (let i = 0; i < PACK.length; i++) order.push(i);
  return shuffle(order, random);
}
