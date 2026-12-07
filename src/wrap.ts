/**
 * Word wrap for the back display. The width function is passed in, so the tests can use a fixed-width one.
 */

/**
 * Splits `text` into at most `maxLines` lines of at most `width` px. The last line keeps the rest of the text
 * unbroken: the app lets that one line scroll. A word too long for a line is cut.
 */
export function wrap(text: string, width: number, maxLines: number, widthOf: (s: string) => number): string[] {
  const words = text.split(" ").filter((w) => w.length > 0);
  const lines: string[] = [];
  let line = "";
  let i = 0;
  while (i < words.length && lines.length < maxLines - 1) {
    const word = words[i];
    const candidate = line ? `${line} ${word}` : word;
    if (widthOf(candidate) <= width) {
      line = candidate;
      i++;
      continue;
    }
    if (!line) {
      // One word wider than the line: cut it.
      let cut = word.length - 1;
      while (cut > 1 && widthOf(word.slice(0, cut)) > width) cut--;
      lines.push(word.slice(0, cut));
      words[i] = word.slice(cut);
      continue;
    }
    lines.push(line);
    line = "";
  }
  const rest = [line, ...words.slice(i)].filter((w) => w.length > 0).join(" ");
  if (rest) lines.push(rest);
  return lines;
}
