/** One page and a small API. GITHUB_REPO set means the live desk. Not set means the demo. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { Desk, DeskError, Refused } from "./desk.ts";
import type { Present } from "./desk.ts";
import { DemoBag, demoHelper } from "./demo.ts";
import { KIND_NAMES } from "./letters.ts";
import { openLiveDesk, SetupError } from "./settings.ts";
import type { Env } from "./settings.ts";

const PAGE_FILES: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/knit.js": ["knit.js", "text/javascript; charset=utf-8"],
  "/jingle.js": ["jingle.js", "text/javascript; charset=utf-8"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
  "/card.jpg": ["card.jpg", "image/jpeg"],
  "/fonts/comic-neue-latin-400-normal.woff2": ["fonts/comic-neue-latin-400-normal.woff2", "font/woff2"],
  "/fonts/comic-neue-latin-700-normal.woff2": ["fonts/comic-neue-latin-700-normal.woff2", "font/woff2"],
};

const SAFETY = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

interface Visit {
  desk: Desk;
  bag: DemoBag;
  seen: number;
  own: number;
}

const MAX_VISITS = 400;
const MAX_OWN = 12;
const VISIT_LASTS = 2 * 60 * 60_000;
const MAX_BODY = 16_000;

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createDesk(env: Env): Server {
  const live = Boolean(env.GITHUB_REPO);
  const visits = new Map<string, Visit>();
  let liveDesk: Promise<Desk> | undefined;
  let tokens = 60;
  let filled = Date.now();

  /** Enough for a busy afternoon, not enough to run up a bill. */
  function spend(): void {
    const now = Date.now();
    tokens = Math.min(60, tokens + ((now - filled) / 1000) * 30);
    filled = now;
    if (tokens < 1) throw new HttpError(429, "The desk is very busy. Try again in a few seconds.");
    tokens--;
  }

  /** Each visitor to the demo gets a desk of their own, kept in memory only. */
  function visit(request: IncomingMessage, response: ServerResponse): Visit {
    const id = /(?:^|;\s*)desk=([\w-]{20,40})(?:;|$)/.exec(request.headers.cookie ?? "")?.[1];
    const now = Date.now();
    const old = id ? visits.get(id) : undefined;
    if (id && old && now - old.seen < VISIT_LASTS) {
      old.seen = now;
      visits.delete(id);
      visits.set(id, old);
      return old;
    }
    if (visits.size >= MAX_VISITS) visits.delete(visits.keys().next().value!);
    const bag = new DemoBag();
    const fresh: Visit = { bag, desk: new Desk(bag, demoHelper), seen: now, own: 0 };
    const name = randomBytes(18).toString("base64url");
    visits.set(name, fresh);
    const secure = request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    response.setHeader("Set-Cookie", `desk=${name}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200${secure}`);
    return fresh;
  }

  function openLive(): Promise<Desk> {
    liveDesk ??= openLiveDesk(env).catch((error: unknown) => {
      liveDesk = undefined;
      throw error;
    });
    return liveDesk;
  }

  async function api(name: string, request: IncomingMessage, response: ServerResponse): Promise<unknown> {
    const reading = request.method === "GET";
    if (reading !== (name === "desk")) throw new HttpError(405, "That isn't how this works.");
    const body = reading ? {} : await readBody(request);
    spend();
    const here = live ? undefined : visit(request, response);
    let desk: Desk;
    try {
      desk = here?.desk ?? (await openLive());
    } catch (error) {
      if (error instanceof SetupError && (reading || name === "mail")) return { desk: { mode: "live", repo: env.GITHUB_REPO, setup: error.message, presents: [] } };
      throw error;
    }
    const id = String(body.id ?? "");
    const extra = await act();
    return { desk: view(desk, live), ...extra };

    async function act(): Promise<object> {
      switch (name) {
        case "desk":
          return {};
        case "mail":
          return { added: await desk.round() };
        case "unwrap":
          return { open: desk.unwrap(id) };
        case "peek":
          return { open: desk.peek(id) };
        case "pardon":
          return { open: desk.pardon(id) };
        case "rewrite":
          return { open: desk.rewrite(id, String(body.reply ?? "")) };
        case "bin":
          desk.bin(id);
          return {};
        case "stamp":
          await desk.stamp(id, String(body.seal ?? ""));
          return {};
        case "check":
          await desk.check(id);
          return {};
        case "letter": {
          if (!here) throw new HttpError(404, "Only the demo takes letters by hand.");
          const text = String(body.text ?? "").trim().slice(0, 4000);
          if (!text) throw new DeskError("Write something in the letter first.");
          if (here.own >= MAX_OWN) throw new DeskError("That's plenty of letters for one demo. Start over to write more.");
          here.own++;
          const present = await desk.take(here.bag.own(String(body.title ?? "").trim().slice(0, 120), text));
          return { arrived: present.letter.id };
        }
        case "reset": {
          if (!here) throw new HttpError(404, "Only the demo can start over.");
          here.bag = new DemoBag();
          here.desk = desk = new Desk(here.bag, demoHelper);
          here.own = 0;
          return {};
        }
        default:
          throw new HttpError(404, "Nothing here.");
      }
    }
  }

  return createServer((request, response) => {
    for (const [header, value] of Object.entries(SAFETY)) response.setHeader(header, value);
    const path = (request.url ?? "/").split("?", 1)[0]!;
    if (path.startsWith("/api/")) {
      response.setHeader("Cache-Control", "no-store");
      api(path.slice(5), request, response).then(
        (answer) => send(response, 200, answer),
        (error: unknown) => {
          if (error instanceof HttpError) return send(response, error.status, { error: error.message });
          if (error instanceof DeskError || error instanceof SetupError) return send(response, 409, { error: error.message });
          console.error(error);
          const text = error instanceof Refused ? `GitHub said no (${error.message}). Check the connector and its rules.` : "Something went wrong at the desk. Nothing was posted.";
          send(response, 502, { error: text });
        },
      );
      return;
    }
    const known = Object.hasOwn(PAGE_FILES, path) ? PAGE_FILES[path] : undefined;
    if (!known || (request.method !== "GET" && request.method !== "HEAD")) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Nothing here.");
      return;
    }
    const data = readFileSync(new URL(`../public/${known[0]}`, import.meta.url));
    response.writeHead(200, {
      "Content-Type": known[1],
      "Content-Length": data.length,
      "Cache-Control": path.startsWith("/fonts/") ? "public, max-age=604800" : "no-cache",
    });
    response.end(request.method === "HEAD" ? undefined : data);
  });
}

/** Everything the page may know. The reply stays inside until you unwrap it. */
function view(desk: Desk, live: boolean) {
  return {
    mode: live ? "live" : "demo",
    repo: desk.repo,
    helper: { name: desk.helper.name, isModel: desk.helper.isModel, note: desk.helperNote },
    presents: [...desk.presents.values()].map(viewPresent),
  };
}

function viewPresent({ letter, list, quote, state, helper, trick, reply, postedUrl }: Present) {
  const { id, kind, number, title, author } = letter;
  return { id, kind: KIND_NAMES[kind], number, title, author, list, quote, state, helper, trick, ...(state === "posted" ? { reply, postedUrl } : {}) };
}

function send(response: ServerResponse, status: number, answer: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(answer));
}

/** The odd header and the content type make a browser refuse to send this from another site. */
async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const site = request.headers["sec-fetch-site"];
  if (request.headers["x-desk"] !== "1" || !request.headers["content-type"]?.startsWith("application/json") || (site && site !== "same-origin")) {
    throw new HttpError(403, "Only the desk itself can ask for that.");
  }
  let text = "";
  request.setEncoding("utf8");
  for await (const chunk of request) {
    text += chunk;
    if (text.length > MAX_BODY) throw new HttpError(413, "That's too long.");
  }
  try {
    const value: unknown = JSON.parse(text || "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Falls through to the same answer.
  }
  throw new HttpError(400, "That didn't make sense.");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  createDesk(process.env).listen(port, () => {
    console.log(`The desk is open on http://localhost:${port} (${process.env.GITHUB_REPO ? `live, ${process.env.GITHUB_REPO}` : "demo"}).`);
  });
}
