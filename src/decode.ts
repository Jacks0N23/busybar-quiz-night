/**
 * Text from Open Trivia DB, made safe for the bar's fonts.
 *
 * The app asks for `encode=url3986`, so every field is percent-encoded UTF-8. The bar's fonts are ASCII only,
 * so accented letters and typographic punctuation are turned into their closest ASCII form, and anything
 * left over becomes "?". Pure: no API of the bar here, so it runs in the Node tests too.
 */

/** Non-ASCII characters and the ASCII they become. Letters not listed fall back to "?". */
const ASCII: Record<string, string> = {
  " ": " ", "¡": "!", "«": "\"", "»": "\"", "°": " deg", "²": "2", "³": "3",
  "´": "'", "·": ".", "½": "1/2", "¼": "1/4", "¾": "3/4", "¿": "?", "×": "x",
  "÷": "/", "µ": "u", "©": "(c)", "®": "(R)", "£": "GBP ", "€": "EUR ", "¥": "JPY ",
  "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-", "−": "-",
  "‘": "'", "’": "'", "‚": "'", "‛": "'", "′": "'", "“": "\"", "”": "\"",
  "„": "\"", "″": "\"", "…": "...", "•": "*", "™": "(TM)", "→": "->", "←": "<-",
  "Æ": "AE", "æ": "ae", "Œ": "OE", "œ": "oe", "ß": "ss", "Ð": "D", "ð": "d",
  "Þ": "Th", "þ": "th", "Ø": "O", "ø": "o", "Ł": "L", "ł": "l", "ı": "i",
  "Đ": "D", "đ": "d", "π": "pi", "α": "alpha", "β": "beta", "γ": "gamma",
  "Δ": "Delta", "δ": "delta", "Ω": "Omega", "ω": "omega", "μ": "mu", "Σ": "Sigma",
};

/** Base letters for the Latin-1 Supplement and Latin Extended-A blocks, by code point. */
const LATIN1 = "AAAAAAACEEEEIIII" + "DNOOOOOxOUUUUYTs" + "aaaaaaaceeeeiiii" + "dnooooo/ouuuuyty"; // U+00C0..U+00FF
const LATIN_A =
  "AaAaAaCcCcCcCcDdDdEeEeEeEeEeGgGgGgGgHhHhIiIiIiIiIiJjJjKkkLlLlLlLlLlNnNnNnnNnOoOoOoOoRrRrRrSsSsSsSsTtTtTtUuUuUuUuUuUuWwYyYZzZzZzs"; // U+0100..U+017F

/** One character as ASCII: itself when printable, a close spelling, or "?". */
function asciiOf(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= 0x20 && code < 0x7f) return ch;
  if (code === 0x0a || code === 0x0d || code === 0x09) return " ";
  const mapped = ASCII[ch];
  if (mapped !== undefined) return mapped;
  if (code >= 0xc0 && code <= 0xff) return LATIN1.charAt(code - 0xc0);
  if (code >= 0x100 && code <= 0x17f) return LATIN_A.charAt(code - 0x100);
  // Combining accents (U+0300..U+036F) add nothing to the base letter before them.
  if (code >= 0x300 && code <= 0x36f) return "";
  return "?";
}

/** Any string as printable ASCII, with runs of spaces squeezed and the ends trimmed. */
export function toAscii(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // A surrogate pair (an emoji or a rare letter) is one character: one "?".
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      out += "?";
      i++;
      continue;
    }
    out += asciiOf(text.charAt(i));
  }
  return out.replace(/ {2,}/g, " ").trim();
}

/** Decodes UTF-8 bytes into a string; a broken sequence becomes U+FFFD. */
function utf8(bytes: number[]): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let code = 0xfffd;
    let need = 0;
    if (b < 0x80) code = b;
    else if (b >= 0xc2 && b < 0xe0) { code = b & 0x1f; need = 1; }
    else if (b >= 0xe0 && b < 0xf0) { code = b & 0x0f; need = 2; }
    else if (b >= 0xf0 && b < 0xf5) { code = b & 0x07; need = 3; }
    i++;
    let ok = true;
    for (let k = 0; k < need; k++) {
      const c = bytes[i];
      if (c === undefined || (c & 0xc0) !== 0x80) { ok = false; break; }
      code = (code << 6) | (c & 0x3f);
      i++;
    }
    if (!ok) code = 0xfffd;
    if (code > 0xffff) {
      code -= 0x10000;
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
    } else out += String.fromCharCode(code);
  }
  return out;
}

/**
 * Percent-decoding that never throws: `decodeURIComponent` refuses a stray "%" or broken UTF-8,
 * and one bad question must not stop the game.
 */
export function percentDecode(text: string): string {
  const bytes: number[] = [];
  let out = "";
  const flush = () => {
    if (bytes.length) {
      out += utf8(bytes);
      bytes.length = 0;
    }
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === "%" && i + 2 < text.length && /^[0-9a-fA-F]{2}$/.test(text.slice(i + 1, i + 3))) {
      bytes.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
      continue;
    }
    flush();
    out += ch;
  }
  flush();
  return out;
}

/** A field of an `encode=url3986` answer, ready for the screen. */
export function decodeField(text: unknown): string {
  return typeof text === "string" ? toAscii(percentDecode(text)) : "";
}
