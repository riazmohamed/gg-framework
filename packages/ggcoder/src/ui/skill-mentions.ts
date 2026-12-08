/**
 * `$skill` in the terminal's input box: the desktop composer's `$` picker
 * (gg-app composer-tokens.ts + SkillChips.tsx), as text. Typing `$` and part of
 * a skill's name opens a menu; a picked skill stays in the message as `$name`,
 * and on send each known `$name` becomes the same "Skills to use" block the
 * desktop appends, so a session reads alike in either app.
 */

/** The desktop's heading, verbatim: gg-app's parseSkills restores chips from it. */
export const SKILL_HEADING = "Skills to use (load each with your skill tool before you start):";

const NAME_CHAR = /[\p{L}\p{N}._:-]/u;
const OPENS_AFTER = /[\s([{>]/;

/** True when `pos` sits inside an open ``` fence (fences count only at a line's start). */
export function inCodeFence(text: string, pos: number): boolean {
  let fences = 0;
  let from = 0;
  for (;;) {
    const s = text.indexOf("```", from);
    if (s < 0 || s + 3 > pos) break;
    let i = s - 1;
    while (i >= 0 && text[i] !== "\n" && /\s/.test(text[i] ?? "")) i--;
    if (i < 0 || text[i] === "\n") fences++;
    const nl = text.indexOf("\n", s + 3);
    if (nl < 0) break;
    from = nl + 1;
  }
  return fences % 2 === 1;
}

function startsWord(text: string, at: number): boolean {
  return at === 0 || OPENS_AFTER.test(text[at - 1] ?? "");
}

/** The `$word` the cursor is in: `text.slice(from, to)` is `$` plus the word. */
export interface SkillToken {
  query: string;
  from: number;
  to: number;
}

/**
 * The `$skill` word at the cursor, or null. Opens only at a line's start or
 * after whitespace or `( [ { >`, never inside a code fence, and `$` followed by
 * a digit is a price, not a skill.
 */
export function skillToken(text: string, cursor: number): SkillToken | null {
  const caret = Math.max(0, Math.min(cursor, text.length));
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  let at = caret;
  while (at > lineStart && NAME_CHAR.test(text[at - 1] ?? "")) at--;
  const from = at - 1;
  if (from < lineStart || text[from] !== "$" || !startsWord(text, from)) return null;
  let to = caret;
  while (to < text.length && NAME_CHAR.test(text[to] ?? "")) to++;
  if (/^\p{N}/u.test(text.slice(at, to))) return null;
  if (inCodeFence(text, from)) return null;
  return { query: text.slice(at, caret), from, to };
}

export interface NamedSkill {
  name: string;
  description: string;
  hidden?: boolean;
}

/** Visible skills whose name starts with the query first, then ones that contain it. */
export function filterSkills<T extends NamedSkill>(skills: readonly T[], query: string): T[] {
  const q = query.toLowerCase();
  const visible = skills.filter((s) => !s.hidden);
  if (!q) return visible;
  const starts = visible.filter((s) => s.name.toLowerCase().startsWith(q));
  const holds = visible.filter(
    (s) => !s.name.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q),
  );
  return [...starts, ...holds];
}

/** Put the picked skill in place of the `$word`: returns the new text and cursor. */
export function completeSkill(
  text: string,
  token: SkillToken,
  name: string,
): { text: string; cursor: number } {
  const after = text.slice(token.to);
  const insert = `$${name}${after.startsWith(" ") ? "" : " "}`;
  const next = text.slice(0, token.from) + insert + after;
  return { text: next, cursor: token.from + insert.length + (after.startsWith(" ") ? 1 : 0) };
}

/**
 * On send: take every known `$name` out of the message (outside code fences, at
 * a word start) and name those skills in the desktop's block at the end. Text
 * with no known `$name` comes back unchanged.
 */
export function applySkillMentions(text: string, names: readonly string[]): string {
  const known = new Map(names.map((n) => [n.toLowerCase(), n]));
  const picked: string[] = [];
  const re = /\$([\p{L}\p{N}._:-]+)/gu;
  let out = "";
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const from = m.index;
    const word = (m[1] ?? "").replace(/[.:,]+$/, "");
    const lower = word.toLowerCase();
    if (!word || !known.has(lower) || !startsWord(text, from) || inCodeFence(text, from)) {
      continue;
    }
    const end = from + 1 + word.length;
    out += text.slice(last, from);
    last = end;
    const name = known.get(lower) ?? word;
    if (!picked.includes(name)) picked.push(name);
  }
  if (picked.length === 0) return text;
  out += text.slice(last);
  const body = out
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trimEnd())
    .join("\n")
    .trim();
  const block = `${SKILL_HEADING}\n${picked.map((n) => `- ${n}`).join("\n")}`;
  return body ? `${body}\n\n${block}` : block;
}
