/**
 * Connects GitHub to one Sprite and shuts it down to one repository.
 *
 *   node scripts/connect-github.mjs <sprite> <owner/repo> <your GitHub name>
 *
 * 1. Prints a GitHub consent link that asks for public repositories only.
 * 2. Waits for you to agree. Until step 3 no Sprite can use the connector.
 * 3. Lets only Sprites with the label use it, and only on that repository's issue paths.
 * 4. Sets an automation that checks the mail every three hours. It can't stamp anything.
 */
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

const [sprite, repo, me] = process.argv.slice(2);
if (!sprite || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? "") || !me) {
  console.error("Use: node scripts/connect-github.mjs <sprite> <owner/repo> <your GitHub name>");
  process.exit(1);
}
const FLY = process.env.FLY ?? "fly";
const ORG = process.env.ORG ?? "personal";
const LABEL = "nice-desk";

const fly = (...args) => execFileSync(FLY, ["sprites", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const api = (path, ...curl) => JSON.parse(fly("api", "-o", ORG, path, ...(curl.length ? ["--", ...curl] : [])));
const github = () => api("/v1/oauth/connections").connections.find((connection) => connection.provider === "github");

let connection = github();
if (connection) {
  console.log("GitHub is already connected. Only the rules will change.");
} else {
  const { authorize_url: link } = api("/v1/oauth/github/authorize?scopes=public_repo");
  console.log(`Open this link and agree. If it has expired, run this again.\n\n${link}\n\nWaiting...`);
  for (let i = 0; i < 100 && !connection; i++) {
    await wait(5000);
    connection = github();
  }
  if (!connection) {
    console.error("No answer yet. Run this again for a fresh link.");
    process.exit(1);
  }
}

const policy = { access_policy: { allow_all: false, sprite_labels: [LABEL], allowed_endpoints: [`/repos/${repo}/issues*`] } };
api(`/v1/oauth/connections/${connection.id}`, "-X", "PUT", "-H", "Content-Type: application/json", "-d", JSON.stringify(policy));
const now = github().access_policy;
if (JSON.stringify(now.allowed_endpoints) !== JSON.stringify(policy.access_policy.allowed_endpoints) || now.allow_all) {
  console.error("The rules did not stick. Check the connector in the Fly dashboard before you go on.");
  process.exit(1);
}
fly("config", "update", "-o", ORG, sprite, "--label", LABEL);
fly("automations", "create", "-o", ORG, "-s", sprite, "check-mail", "--cron", "0 */3 * * *", "--after", "sleep_if_woken", "--timeout", "5m", "--exec", "--", "node", "/home/sprite/desk/src/round.ts");
console.log(`Done. Sprites labelled ${LABEL} can now use /repos/${repo}/issues and nothing else.`);
console.log(`Next: sh scripts/deploy.sh ${sprite} GITHUB_REPO=${repo} GITHUB_ME=${me}`);
