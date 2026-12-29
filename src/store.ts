/** The live desk, kept in one JSON file on the Sprite's own disk. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Present } from "./desk.ts";

export function load(file: string): Present[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  // A damaged file stops the desk on purpose. Starting empty could post something twice.
  return JSON.parse(text) as Present[];
}

/** Written beside the old file, then swapped in, so a crash leaves a whole file behind. */
export function save(file: string, presents: Present[]): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(presents, null, 1), { mode: 0o600 });
  renameSync(`${file}.new`, file);
}
