/**
 * The real mailbag. Every call goes through the Sprites GitHub connector, which adds the
 * credential outside the Sprite. This process never has a token to lose.
 *
 * It makes GET requests, and exactly one kind of POST: a comment on a thread in the one
 * repository it was set up for.
 */
import { letterMark } from "./letters.ts";
import type { Letter } from "./letters.ts";
import { Refused } from "./desk.ts";
import type { Look, Mailbag } from "./desk.ts";

interface User {
  login?: string;
  type?: string;
}
interface Issue {
  number: number;
  title: string;
  body: string | null;
  state: string;
  locked?: boolean;
  user: User | null;
  html_url: string;
  pull_request?: unknown;
}
interface Comment {
  id: number;
  body: string | null;
  user: User | null;
  html_url: string;
  issue_url: string;
}

const REPO = /^[\w.-]+\/[\w.-]+$/;
const FORTNIGHT = 14 * 24 * 60 * 60_000;

export class GitHubBag implements Mailbag {
  readonly repo: string;
  readonly #base: string;
  readonly #me: string;
  readonly #ownIssues: boolean;
  readonly #now: () => number;

  constructor(options: { gateway: string; repo: string; me: string; ownIssues?: boolean; now?: () => number }) {
    if (!REPO.test(options.repo)) throw new Error("Set GITHUB_REPO to owner/name.");
    this.repo = options.repo;
    this.#base = `${options.gateway.replace(/\/$/, "")}/repos/${options.repo}`;
    this.#me = options.me.toLowerCase();
    this.#ownIssues = options.ownIssues ?? false;
    this.#now = options.now ?? Date.now;
  }

  async #call<T>(path: string, body?: { body: string }): Promise<T> {
    const response = await fetch(this.#base + path, {
      method: body ? "POST" : "GET",
      headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "naughty-or-nice", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : null,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return (await response.json()) as T;
    const message = `status ${response.status}`;
    // A 4xx is a clear no. Anything else could have gone through.
    throw response.status >= 400 && response.status < 500 ? new Refused(message) : new Error(message);
  }

  #fromOthers(user: User | null): boolean {
    return Boolean(user?.login) && user!.login!.toLowerCase() !== this.#me && user!.type !== "Bot";
  }

  async fetch(): Promise<Letter[]> {
    const since = new Date(this.#now() - FORTNIGHT).toISOString();
    const [issues, comments] = await Promise.all([
      this.#call<Issue[]>(`/issues?state=open&sort=updated&direction=desc&per_page=30&since=${since}`),
      this.#call<Comment[]>(`/issues/comments?sort=created&direction=desc&per_page=30&since=${since}`),
    ]);
    const open = new Map(issues.map((issue) => [issue.number, issue]));
    const letters = issues.filter((issue) => !issue.locked && issue.user && (this.#ownIssues || this.#fromOthers(issue.user))).map((issue) => this.#fromIssue(issue));
    for (const comment of comments) {
      const issue = open.get(Number(comment.issue_url.split("/").pop()));
      if (issue && !issue.locked && this.#fromOthers(comment.user)) letters.push(this.#fromComment(comment, issue));
    }
    return letters.sort((a, b) => a.number - b.number);
  }

  #fromIssue(issue: Issue): Letter {
    const kind = issue.pull_request ? "review" : "issue";
    return { id: `${kind}:${issue.number}`, kind, repo: this.repo, number: issue.number, title: issue.title, author: issue.user!.login!, body: issue.body ?? "", url: issue.html_url };
  }

  #fromComment(comment: Comment, issue: Issue): Letter {
    return { id: `comment:${issue.number}:${comment.id}`, kind: "comment", repo: this.repo, number: issue.number, title: issue.title, author: comment.user!.login!, body: comment.body ?? "", url: comment.html_url };
  }

  async look(letter: Letter): Promise<{ look: Look; letter?: Letter }> {
    try {
      const issue = await this.#call<Issue>(`/issues/${letter.number}`);
      if (issue.state !== "open" || issue.locked) return { look: "gone" };
      const now = letter.kind === "comment" ? this.#fromComment(await this.#call<Comment>(`/issues/comments/${letter.id.split(":")[2]}`), issue) : this.#fromIssue(issue);
      return letterMark(now) === letterMark(letter) ? { look: "same" } : { look: "changed", letter: now };
    } catch (error) {
      if (error instanceof Refused && /40[4]|410/.test(error.message)) return { look: "gone" };
      throw error;
    }
  }

  async post(letter: Letter, reply: string): Promise<{ url: string }> {
    const comment = await this.#call<Comment>(`/issues/${letter.number}/comments`, { body: reply });
    return { url: comment.html_url };
  }

  async find(letter: Letter, reply: string): Promise<{ url: string } | null> {
    const since = new Date(this.#now() - 24 * 60 * 60_000).toISOString();
    const comments = await this.#call<Comment[]>(`/issues/${letter.number}/comments?per_page=100&since=${since}`);
    const mine = comments.find((c) => c.user?.login?.toLowerCase() === this.#me && (c.body ?? "").replace(/\r\n/g, "\n").trim() === reply);
    return mine ? { url: mine.html_url } : null;
  }
}

const GATEWAY = "http://sprite.internal/v1/gateway";

interface Connection {
  provider?: string;
  gateway_base_url?: string;
  upstream_host?: string;
  display_name?: string;
}

/** Ask the Sprite which connectors it may use. */
export async function connections(gateway = GATEWAY): Promise<Connection[]> {
  try {
    const response = await fetch(`${gateway}/list`, { signal: AbortSignal.timeout(5000) });
    const data = (await response.json()) as { connections?: Connection[] };
    return data.connections ?? [];
  } catch {
    return [];
  }
}
