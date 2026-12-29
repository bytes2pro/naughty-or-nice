/**
 * The desk. Every letter becomes a present or a lump of coal, and this file is the only
 * way from one state to the next:
 *
 *   wrapped -> unwrapped -> posting -> posted
 *      coal -> unwrapped (a pardon, and you write the reply yourself)
 *   unwrapped -> binned, and an unclear posting -> unsure
 *
 * Nothing can be posted from "wrapped". You have to have opened it first.
 */
import { digest, letterMark, MAX_REPLY, rattles, visible } from "./letters.ts";
import type { Letter, List } from "./letters.ts";
import { judge, scriptedHelper } from "./helper.ts";
import type { Helper } from "./helper.ts";

export type State = "wrapped" | "unwrapped" | "coal" | "posting" | "posted" | "unsure" | "binned";

export interface Present {
  letter: Letter;
  /** The letter as it was when it was judged. */
  mark: string;
  list: List;
  quote: string;
  state: State;
  reply: string;
  helper: string;
  trick: boolean;
  postedUrl?: string | undefined;
}

export type Look = "same" | "changed" | "gone";

/** Where letters come from and the one thing that can be done about them. */
export interface Mailbag {
  repo: string;
  fetch(): Promise<Letter[]>;
  /** Read one letter again, just before posting. */
  look(letter: Letter): Promise<{ look: Look; letter?: Letter }>;
  /** Post one comment. There is no close, no label, no merge and no edit. */
  post(letter: Letter, reply: string): Promise<{ url: string }>;
  /** After an unclear answer: is this exact comment there? */
  find(letter: Letter, reply: string): Promise<{ url: string } | null>;
}

/** Said when GitHub gave a clear no, so nothing was posted. */
export class Refused extends Error {}

export class DeskError extends Error {}

export interface OpenPresent {
  id: string;
  reply: string;
  letter: Letter;
  /** What you can see of the letter, and any words hidden in it. */
  text: string;
  hidden: string;
  trick: boolean;
  /** Changes if the text, the place or the letter changes. */
  seal: string;
  rattles: string[];
  state: State;
}

export const sealOf = (present: Present): string =>
  digest(present.letter.repo, present.letter.number, present.letter.kind, present.reply, present.mark);

export class Desk {
  readonly presents = new Map<string, Present>();
  helperNote = "";
  #round: Promise<number> | undefined;
  readonly #bag: Mailbag;
  readonly #helper: Helper;
  readonly #save: (presents: Present[]) => void;

  constructor(bag: Mailbag, helper: Helper, saved: Present[] = [], save: (presents: Present[]) => void = () => {}) {
    this.#bag = bag;
    this.#helper = helper;
    this.#save = save;
    for (const present of saved) {
      // A stop in the middle of posting leaves it unclear. Never guess, and never post twice.
      if (present.state === "posting") present.state = "unsure";
      this.presents.set(present.letter.id, present);
    }
  }

  get repo(): string {
    return this.#bag.repo;
  }

  get helper(): Helper {
    return this.#helper;
  }

  /** Bring in the mail. Two presses at once share one round. */
  round(limit = 30): Promise<number> {
    this.#round ??= this.#bringIn(limit).finally(() => (this.#round = undefined));
    return this.#round;
  }

  async #bringIn(limit: number): Promise<number> {
    this.helperNote = "";
    const fresh = (await this.#bag.fetch()).filter((letter) => {
      const old = this.presents.get(letter.id);
      // An edited letter is judged again, unless you are already reading it. The stamp checks that case.
      return !old || (old.mark !== letterMark(letter) && (old.state === "wrapped" || old.state === "coal"));
    });
    const now = fresh.slice(0, limit);
    for (let i = 0; i < now.length; i += 4) this.#place(await Promise.all(now.slice(i, i + 4).map((letter) => this.#wrap(letter))));
    return now.length;
  }

  async take(letter: Letter): Promise<Present> {
    const present = await this.#wrap(letter);
    this.#place([present]);
    return present;
  }

  #place(presents: Present[]): void {
    for (const present of presents) this.presents.set(present.letter.id, present);
    this.#keep();
  }

  async #wrap(letter: Letter): Promise<Present> {
    let helper = this.#helper;
    let opinion;
    try {
      opinion = await judge(helper, letter);
    } catch (error) {
      if (!helper.isModel) throw error;
      console.error("The model could not read a letter.", error instanceof Error ? error.message : error);
      this.helperNote = `${helper.name} didn't answer, so the scripted helper sorted some letters.`;
      helper = scriptedHelper;
      opinion = await judge(helper, letter);
    }
    return {
      letter,
      mark: letterMark(letter),
      list: opinion.list,
      quote: opinion.quote,
      reply: opinion.reply ?? "",
      state: opinion.reply ? "wrapped" : "coal",
      helper: helper.name,
      trick: opinion.trick ?? false,
    };
  }

  unwrap(id: string): OpenPresent {
    const present = this.#get(id);
    if (present.state === "wrapped") {
      present.state = "unwrapped";
      this.#keep();
    }
    if (present.state === "coal") throw new DeskError("There is only coal in here.");
    return this.#open(present);
  }

  /** Read a letter that got coal. There is no reply in it, so there is nothing to stamp. */
  peek(id: string): OpenPresent {
    return this.#open(this.#get(id));
  }

  /** You think the coal was a mistake. You write the reply, not the helper. */
  pardon(id: string): OpenPresent {
    const present = this.#get(id);
    if (present.state !== "coal") throw new DeskError("Only coal can be pardoned.");
    present.state = "unwrapped";
    present.list = "nice";
    present.reply = "";
    this.#keep();
    return this.#open(present);
  }

  rewrite(id: string, reply: string): OpenPresent {
    const present = this.#get(id);
    if (present.state !== "unwrapped") throw new DeskError("Unwrap it first, then change it.");
    if (reply.length > MAX_REPLY) throw new DeskError(`Keep it under ${MAX_REPLY} characters.`);
    present.reply = reply.replace(/\r\n/g, "\n").trim();
    this.#keep();
    return this.#open(present);
  }

  bin(id: string): void {
    const present = this.#get(id);
    if (present.state !== "unwrapped" && present.state !== "coal") throw new DeskError("Unwrap it before you bin it.");
    present.state = "binned";
    this.#keep();
  }

  /** The only road out. `seal` is the one shown under the text you read. */
  async stamp(id: string, seal: string): Promise<Present> {
    const present = this.#get(id);
    if (present.state === "posted" || present.state === "posting") throw new DeskError("This was already stamped. A seal works once.");
    if (present.state !== "unwrapped") throw new DeskError("Unwrap it and read it first.");
    if (!present.reply) throw new DeskError("The letter is empty. Write something first.");
    if (seal !== sealOf(present)) throw new DeskError("This changed after you read it. Read it again, then stamp it.");

    // Taken before the first wait, so a second press can't get past the check above.
    present.state = "posting";
    this.#keep();
    const reply = present.reply;
    try {
      const { look, letter } = await this.#bag.look(present.letter);
      if (look === "gone") throw new Refused("That thread is closed, locked or gone, so nothing was posted.");
      if (look === "changed" && letter) {
        await this.take(letter);
        throw new Refused("The writer changed their letter after you read it. Nothing was posted. It has been sorted again.");
      }
    } catch (error) {
      // Nothing has been sent yet, so it is safe to put it back.
      if (this.presents.get(id) === present) present.state = "unwrapped";
      this.#keep();
      throw error instanceof Refused ? new DeskError(error.message) : new DeskError("GitHub didn't answer. Nothing was posted.");
    }
    try {
      present.postedUrl = (await this.#bag.post(present.letter, reply)).url;
      present.state = "posted";
    } catch (error) {
      present.state = error instanceof Refused ? "unwrapped" : "unsure";
      this.#keep();
      throw new DeskError(error instanceof Refused ? `GitHub said no: ${error.message}` : "It's not clear if that was posted. Use Check before you try again.");
    }
    this.#keep();
    return present;
  }

  /** Settle an unclear posting by looking for the comment. */
  async check(id: string): Promise<Present> {
    const present = this.#get(id);
    if (present.state !== "unsure") throw new DeskError("There is nothing to check here.");
    const found = await this.#bag.find(present.letter, present.reply).catch(() => {
      throw new DeskError("GitHub didn't answer. Try the check again in a moment.");
    });
    present.state = found ? "posted" : "unwrapped";
    present.postedUrl = found?.url;
    this.#keep();
    return present;
  }

  #get(id: string): Present {
    const present = this.presents.get(id);
    if (!present) throw new DeskError("That letter isn't on the desk.");
    return present;
  }

  #open(present: Present): OpenPresent {
    const { letter, reply, state, trick } = present;
    if (state === "wrapped") throw new DeskError("Unwrap it first.");
    const { text, words } = visible(letter.body);
    return { id: letter.id, reply, letter, text, hidden: words, trick, state, seal: sealOf(present), rattles: rattles(reply, letter) };
  }

  #keep(): void {
    this.#save([...this.presents.values()]);
  }
}
