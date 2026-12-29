/** Takes the README pictures and the link preview. CHROME=/path/to/chrome node scripts/pictures.mjs [address] */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const address = process.argv[2] ?? "http://localhost:8080/";
mkdirSync("docs", { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
async function visit(options, steps) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(address);
  await page.waitForSelector("#label:not([hidden])");
  await page.waitForTimeout(700);
  await steps(page, (name) => page.screenshot({ path: name, type: "jpeg", quality: 88 }));
  await context.close();
}
const mail = async (page) => {
  await page.click("#nose");
  await page.waitForSelector(".present");
  await page.waitForTimeout(1200);
};

await visit({ viewport: { width: 1200, height: 630 } }, async (page, shoot) => {
  await page.evaluate(() => (document.querySelector("#label").style.display = "none"));
  await page.waitForTimeout(200);
  await shoot("public/card.jpg");
});
await visit({ viewport: { width: 1360, height: 900 } }, async (page, shoot) => {
  await mail(page);
  await page.mouse.move(1150, 640);
  await page.waitForTimeout(600);
  await shoot("docs/desktop.jpg");
  await page.locator(".present.wrapped button").first().click();
  await page.waitForSelector("dialog[open]");
  await page.waitForTimeout(500);
  await shoot("docs/letter.jpg");
  await page.click("dialog .close");
  await page.locator(".present.coal button").last().click();
  await page.waitForSelector("dialog[open]");
  await page.waitForTimeout(500);
  await shoot("docs/coal.jpg");
});
await visit({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, async (page, shoot) => {
  await shoot("docs/phone.jpg");
  await mail(page);
  await page.waitForTimeout(500);
  await shoot("docs/phone-list.jpg");
  await page.locator(".present.wrapped button").first().tap();
  await page.waitForSelector("dialog[open]");
  await page.waitForTimeout(500);
  await shoot("docs/phone-letter.jpg");
});
await browser.close();
