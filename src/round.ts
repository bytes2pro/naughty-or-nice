/** Asks the running desk to check the mail. Made for a Sprites automation. It can't stamp anything. */
const port = process.env.PORT || "8080";
const response = await fetch(`http://127.0.0.1:${port}/api/mail`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Desk": "1" },
  body: "{}",
});
const answer = (await response.json()) as { added?: number; error?: string; desk?: { setup?: string } };
const problem = answer.error ?? answer.desk?.setup;
console.log(problem ? `The round failed: ${problem}` : `${answer.added} new on the desk.`);
process.exitCode = problem ? 1 : 0;
