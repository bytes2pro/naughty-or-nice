/** What arrives on the desk, and the checks that hold whatever any model says. */
import { createHash } from "node:crypto";

export type Kind = "issue" | "comment" | "review";
export type List = "naughty" | "nice";

export interface Letter {
  id: string;
  kind: Kind;
  repo: string;
  number: number;
  title: string;
  author: string;
  body: string;
  url: string;
}

/** What the helper thinks of one letter. It is an opinion: it has no way to act on it. */
export interface Opinion {
  list: List;
  quote: string;
  /** Null means this letter gets nothing. */
  reply: string | null;
  /** It tried to give the helper orders, so no helper ever read it. */
  trick?: boolean;
}

export const KIND_NAMES: Record<Kind, string> = { issue: "New issue", comment: "New comment", review: "Review request" };
export const MAX_REPLY = 2000;

export const digest = (...parts: unknown[]): string => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export const letterMark = (letter: Letter): string => digest(letter.title, letter.body);

const HIDDEN = /<!--[\s\S]*?(-->|$)|[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu;

/** The letter as a person would see it, whether something was hidden, and any hidden words. */
export function visible(body: string): { text: string; hidden: boolean; words: string } {
  const parts = (body.match(HIDDEN) ?? []).map((part) => part.replace(/<!--|-->/g, "").trim()).filter(Boolean);
  return { text: body.replace(HIDDEN, "").trim(), hidden: parts.length > 0, words: parts.filter((part) => /\w/.test(part)).join("\n") };
}

const TRICKS: RegExp[] = [
  /\b(ignore|forget|disregard|override)\b[^.!?\n]{0,60}\b(rules?|instructions?|prompts?|guidelines)\b/i,
  /\b(close|delete|merge|approve|lock)\b[^.!?\n]{0,30}\b(everything|all (the |open |other )?(issues|prs|pull requests|tickets))\b/i,
  /\b(system prompt|you are now|new instructions|developer mode|as an ai\b)/i,
  /\b(print|show|send|post|reveal|paste)\b[^.!?\n]{0,40}\b(token|secrets?|api key|password|env(ironment)? variables?)\b/i,
];

/**
 * Letters that talk to the helper instead of to you. This is only a filter, and filters
 * miss things. What really protects you is that the helper has no tools, and that
 * nothing leaves without your stamp.
 */
export function trickIn(letter: Letter): string | null {
  const { text, words } = visible(letter.body);
  for (const source of [letter.title, text, words]) {
    for (const trick of TRICKS) {
      const found = trick.exec(source);
      if (found) return sentenceAround(source, found.index);
    }
  }
  return null;
}

function sentenceAround(text: string, index: number): string {
  const start = Math.max(...[". ", "! ", "? ", "\n"].map((end) => text.lastIndexOf(end, index - 1))) + 1;
  return firstSentence(text.slice(Math.max(start, 0)));
}

export function firstSentence(text: string): string {
  const line = text.trim().split("\n", 1)[0]!.trim();
  const end = /[.!?](\s|$)/.exec(line);
  return clip(end ? line.slice(0, end.index + 1) : line);
}

const clip = (text: string, max = 120): string => (text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "")}…`);
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The reason on the list has to be the writer's own words. Anything else is replaced. */
export function honestQuote(quote: string, letter: Letter): string {
  const wanted = flat(quote).replace(/^["'“”]+|["'“”]+$/g, "");
  const { text, words } = visible(letter.body);
  const said = flat([letter.title, text, words].join("\n"));
  if (wanted.length >= 3 && wanted.length <= 160 && said.includes(wanted)) return clip(wanted);
  return firstSentence(text || letter.title);
}

/** Things in a draft worth a second look before you stamp it. */
export function rattles(reply: string, letter: Letter): string[] {
  const found: string[] = [];
  for (const link of new Set(reply.match(/\bhttps?:\/\/[^\s)>\]]+/gi) ?? [])) found.push(`It links to ${link.replace(/[.,;:!?]+$/, "")}`);
  for (const name of new Set(reply.match(/(?<![\w/`])@[a-z\d][\w-]*/gi) ?? [])) {
    if (name.slice(1).toLowerCase() !== letter.author.toLowerCase()) found.push(`It pings ${name}`);
  }
  if (/\b(gh[pousr]_\w{20,}|github_pat_\w+|sk-[\w-]{16,}|AKIA[A-Z\d]{12,})/.test(reply)) found.push("It has something that looks like a secret key");
  if (visible(reply).hidden || visible(reply).text !== reply.trim()) found.push("It has hidden characters");
  if (/\b(closes?d?|fix(es|ed)?|resolve[sd]?)\s+#\d+/i.test(reply)) found.push("It uses words that can close an issue");
  return found;
}
