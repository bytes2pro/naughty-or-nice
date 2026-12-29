/** Turns environment variables and Sprites connectors into a working live desk. */
import { readFileSync } from "node:fs";
import { Desk } from "./desk.ts";
import { connections, GitHubBag } from "./github.ts";
import { modelHelper, scriptedHelper } from "./helper.ts";
import type { Helper } from "./helper.ts";
import { load, save } from "./store.ts";

export type Env = Record<string, string | undefined>;

/** Said on the page when something still has to be set up. */
export class SetupError extends Error {}

export async function openLiveDesk(env: Env): Promise<Desk> {
  const repo = env.GITHUB_REPO ?? "";
  const me = env.GITHUB_ME ?? "";
  if (!me) throw new SetupError("Set GITHUB_ME to your GitHub name, so your own comments are left out.");
  const gateway = env.GITHUB_URL || (await connector("github", "api.github.com"));
  if (!gateway) throw new SetupError("The GitHub connector isn't connected to this Sprite yet. Connect it, then press the nose.");
  const file = env.DESK_FILE || "desk-data/desk.json";
  const saved = load(file).filter((present) => present.letter.repo === repo);
  return new Desk(new GitHubBag({ gateway, repo, me, ownIssues: env.OWN_ISSUES === "yes" }), await helperFrom(env), saved, (presents) => save(file, presents));
}

async function connector(provider: string, host?: string): Promise<string | undefined> {
  const found = (await connections()).find((c) => c.provider === provider || (host && c.upstream_host === host));
  return found?.gateway_base_url;
}

/**
 * MODEL_URL is the address before /chat/completions. "connector:openai/v1" means the
 * Sprites connector called openai, so the key stays outside the Sprite.
 */
async function helperFrom(env: Env): Promise<Helper> {
  let url = env.MODEL_URL;
  const model = env.MODEL_NAME;
  if (!url || !model) return scriptedHelper;
  const named = /^connector:([\w-]+)(\/.*)?$/.exec(url);
  if (named) {
    const base = await connector(named[1]!);
    if (!base) throw new SetupError(`The ${named[1]} connector isn't connected to this Sprite yet.`);
    url = base.replace(/\/$/, "") + (named[2] ?? "");
  }
  return modelHelper({ url, model, key: env.MODEL_KEY || undefined, notes: notes(env.HOUSE_NOTES || "house-notes.md") });
}

function notes(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8").slice(0, 8000);
  } catch {
    return undefined;
  }
}
