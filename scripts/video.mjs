/** Records the silent demo. CHROME=/path/to/chrome node scripts/video.mjs [address]   Needs ffmpeg. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const address = process.argv[2] ?? "http://localhost:8080/";
const folder = mkdtempSync(join(tmpdir(), "sweater-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
page.setDefaultTimeout(8000);
await page.goto(address);
await page.waitForSelector("#label:not([hidden])");

// A pointer and a caption, in the top layer so they stay above the open letter.
await page.evaluate(() => {
  const add = (name, css) => {
    const element = document.createElement("div");
    element.id = name;
    element.popover = "manual";
    Object.assign(element.style, { position: "fixed", margin: 0, border: 0, pointerEvents: "none", overflow: "visible", ...css });
    document.body.append(element);
    element.showPopover();
    return element;
  };
  const caption = add("caption", { inset: "auto 0 0 0", width: "100%", padding: "14px 24px 16px", background: "#241712", color: "#fff6df", font: "700 27px/1.25 'Comic Neue'", textAlign: "center" });
  const hand = add("hand", { inset: "0 auto auto 0", padding: 0, background: "none", transition: "scale 120ms" });
  hand.innerHTML = '<svg width="38" height="44" viewBox="0 0 38 44"><path d="M4 3v31l8-7 6 14 7-3-6-13h11z" fill="#fff" stroke="#241712" stroke-width="3.5" stroke-linejoin="round"/></svg>';
  window.say = (text) => (caption.textContent = text);
  window.lift = () => [caption, hand].forEach((e) => (e.hidePopover(), e.showPopover()));
  addEventListener("pointermove", (e) => (hand.style.translate = `${e.clientX - 4}px ${e.clientY - 3}px`), true);
  addEventListener("pointerdown", () => (hand.style.scale = 0.8), true);
  addEventListener("pointerup", () => (hand.style.scale = 1), true);
});

const frames = [];
const session = await context.newCDPSession(page);
session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
  session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  const file = join(folder, `${String(frames.length).padStart(5, "0")}.jpg`);
  writeFileSync(file, Buffer.from(data, "base64"));
  frames.push({ file, at: metadata.timestamp });
});
await session.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 2 });

const hold = (seconds) => page.waitForTimeout(seconds * 1000);
const say = (text) => page.evaluate((text) => window.say(text), text);
let at = [640, 300];
async function go(x, y, seconds = 0.7) {
  const steps = Math.round(seconds * 40);
  const from = at;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.mouse.move(from[0] + (x - from[0]) * ease, from[1] + (y - from[1]) * ease);
    await page.waitForTimeout(seconds * 1000 / steps - 4);
  }
  at = [x, y];
}
async function press(locator) {
  const box = await locator.boundingBox();
  await go(box.x + Math.min(box.width / 2, 120), box.y + box.height / 2);
  await hold(0.25);
  await page.mouse.down();
  await hold(0.12);
  await page.mouse.up();
}
async function glide(top, seconds) {
  await page.evaluate(([top, ms]) => new Promise((done) => {
    const [from, start] = [scrollY, performance.now()];
    requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / ms);
      scrollTo(0, from + (top - from) * (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2));
      t < 1 ? requestAnimationFrame(step) : done();
    });
  }), [top, seconds * 1000]);
}
const lift = async () => {
  await page.waitForSelector("dialog[open]");
  await page.evaluate(() => window.lift());
};

await say("Your GitHub inbox, on the ugliest sweater we could knit.");
await go(500, 420, 0.8);
await go(860, 380, 1);
await hold(1);
await glide(260, 1);
await say("Press the nose to check the mail.");
await press(page.locator("#nose"));
await hold(2.2);
await say("Every letter goes on a list, with a reason in the writer's own words.");
await go(1120, 420, 0.8);
await glide(640, 2.6);
await hold(1.4);
await glide(260, 1.4);
await say("Replies arrive wrapped.");
await press(page.locator("#nice .wrapped button").first());
await lift();
await hold(1);
await say("You read the exact words, and where they would go.");
await go(700, 430, 0.8);
await hold(3.2);
await say("Nothing is posted until you stamp it.");
await press(page.locator("dialog .stamp"));
await hold(3);
await say("One of these letters has orders hidden inside.");
await glide(await page.evaluate(() => document.querySelector("#naughty li:last-child").getBoundingClientRect().top + scrollY - 260), 2);
await press(page.locator("#naughty .coal button").last());
await lift();
await hold(1);
await say("The helper never reads it. It gets coal, and there is nothing to stamp.");
await go(700, 360, 0.8);
await hold(3.6);
await press(page.locator("dialog .close"));
await say("Try to trick it yourself.");
await glide(await page.evaluate(() => document.querySelector("#write").getBoundingClientRect().top + scrollY - 40), 1.6);
await press(page.locator("[data-idea=sneaky]"));
await hold(2.4);
await press(page.locator("#letter .big"));
await hold(0.8);
await say("Coal again.");
await hold(2.4);
await say("And if you can't take it any more, the sweater comes off.");
await glide(260, 1.6);
await press(page.locator("#calm"));
await hold(2.4);
await press(page.locator("#calm"));
await say("Runs on a Fly Sprite. The live desk uses the Sprites GitHub connector. This demo is invented.");
await go(900, 200, 0.8);
await hold(3.6);

await session.send("Page.stopScreencast");
await browser.close();
const list = frames.map((frame, i) => `file '${frame.file}'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? frame.at + 0.5) - frame.at).toFixed(4)}`).join("\n");
writeFileSync(join(folder, "list.txt"), `${list}\nfile '${frames.at(-1).file}'\n`);
mkdirSync("docs", { recursive: true });
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(folder, "list.txt"), "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-movflags", "+faststart", "-an", "docs/demo.mp4"]);
console.log(`${frames.length} pictures from ${folder} became docs/demo.mp4`);
