/** A small stand-in for the connector address. It writes down every request it gets. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeIssue {
  number: number;
  title: string;
  body: string | null;
  state: string;
  locked?: boolean;
  user: { login: string; type?: string };
  html_url: string;
  pull_request?: object;
}

export async function fakeGitHub(issues: FakeIssue[]) {
  const comments: { id: number; body: string; user: { login: string; type?: string }; html_url: string; issue_url: string }[] = [];
  const calls: string[] = [];
  const state = { postStatus: 201, savesAnyway: false };
  const say = (number: number, login: string, body: string) => {
    const id = 1000 + comments.length;
    const comment = { id, body, user: { login }, html_url: `https://example.test/${number}#${id}`, issue_url: `https://api.example.test/repos/o/r/issues/${number}` };
    comments.push(comment);
    return comment;
  };
  const server = createServer(async (request, response) => {
    const path = request.url!.split("?")[0]!;
    calls.push(`${request.method} ${path}`);
    let text = "";
    for await (const chunk of request) text += chunk;
    const answer = (status: number, body: unknown) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    const one = /^\/repos\/o\/r\/issues\/(\d+)$/.exec(path);
    const thread = /^\/repos\/o\/r\/issues\/(\d+)\/comments$/.exec(path);
    const comment = /^\/repos\/o\/r\/issues\/comments\/(\d+)$/.exec(path);
    if (path === "/repos/o/r/issues") return answer(200, issues.filter((i) => i.state === "open"));
    if (path === "/repos/o/r/issues/comments") return answer(200, comments);
    if (comment) {
      const found = comments.find((c) => c.id === Number(comment[1]));
      return found ? answer(200, found) : answer(404, {});
    }
    if (thread && request.method === "POST") {
      if (state.postStatus === 201 || state.savesAnyway) say(Number(thread[1]), "santa", JSON.parse(text).body);
      return answer(state.postStatus, comments.at(-1) ?? {});
    }
    if (thread) return answer(200, comments.filter((c) => c.issue_url.endsWith(`/${thread[1]}`)));
    const issue = one && issues.find((i) => i.number === Number(one[1]));
    return issue ? answer(200, issue) : answer(404, {});
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, issues, comments, calls, state, say, close: () => server.close() };
}

export const issue = (number: number, title: string, body: string, more: Partial<FakeIssue> = {}): FakeIssue => ({
  number,
  title,
  body,
  state: "open",
  user: { login: "elf" },
  html_url: `https://example.test/${number}`,
  ...more,
});
