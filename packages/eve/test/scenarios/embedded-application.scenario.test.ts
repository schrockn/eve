import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { access, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolvePnpmInvocation } from "#internal/process/pnpm.js";

const execFileAsync = promisify(execFile);
const repositoryRoot = resolve(import.meta.dirname, "../../../..");
const fixtureRoot = join(repositoryRoot, "apps/fixtures/embedded-triage-cli");
const outputDirectory = join(fixtureRoot, ".output");
const generatedDirectory = join(fixtureRoot, ".eve");

function resolveFixtureInvocation(args: readonly string[]) {
  return resolvePnpmInvocation(["--filter", "embedded-triage-cli", "embedded-triage", ...args]);
}

async function runFixture(...args: string[]) {
  const invocation = resolveFixtureInvocation(args);
  return await execFileAsync(invocation.command, [...invocation.args], {
    cwd: repositoryRoot,
    env: { ...process.env, EVE_MOCK_AUTHORED_MODELS: "", NODE_ENV: "production" },
    maxBuffer: 20 * 1024 * 1024,
    shell: invocation.shell,
  });
}

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  await new Promise<void>((resolveClose, rejectClose) => {
    server.close((error) => (error ? rejectClose(error) : resolveClose()));
  });
  if (address === null || typeof address === "string") throw new Error("Could not reserve a port.");
  return address.port;
}

async function waitForHealth(url: string, child: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error("The embedded application server exited early.");
    try {
      const response = await fetch(`${url}/eve/v1/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error("Timed out waiting for the embedded application server.");
}

describe("embedded triage application", () => {
  beforeAll(async () => {
    await Promise.all(
      [generatedDirectory, outputDirectory].map(async (directory) =>
        rm(directory, { force: true, recursive: true }),
      ),
    );
  });
  afterAll(async () => {
    await Promise.all(
      [generatedDirectory, outputDirectory].map(async (directory) =>
        rm(directory, { force: true, recursive: true }),
      ),
    );
  });

  it("runs a real local task and builds the production workflow application", async () => {
    await expect(access(join(fixtureRoot, "agent"))).rejects.toMatchObject({ code: "ENOENT" });

    const run = await runFixture("run", "./sample-ticket.json");
    expect(JSON.parse(run.stdout)).toEqual({
      category: "authentication",
      priority: "high",
      summary: "Customer cannot sign in after resetting their password.",
    });
    expect(run.stderr).toContain("Triaging support ticket...");
    expect(run.stderr).toContain("Support ticket triage complete.");

    const build = await runFixture("build");
    expect(build.stdout.trim()).toBe(outputDirectory);
    const serverSource = await readFile(join(outputDirectory, "server/index.mjs"), "utf8");
    expect(serverSource).toContain('route: "/.well-known/workflow/v1/flow"');
    expect(serverSource).toContain("embedded:config:embedded-agent.mjs");
    expect(serverSource).toContain("compiled-artifacts-bootstrap.mjs");

    const port = await reservePort();
    const url = `http://127.0.0.1:${port}`;
    const invocation = resolveFixtureInvocation(["serve", String(port)]);
    const server = spawn(invocation.command, [...invocation.args], {
      cwd: repositoryRoot,
      env: { ...process.env, EVE_MOCK_AUTHORED_MODELS: "", NODE_ENV: "production" },
      shell: invocation.shell,
      stdio: "pipe",
    });
    let serverStderr = "";
    server.stderr?.on("data", (chunk: Buffer) => {
      serverStderr += chunk.toString("utf8");
    });
    try {
      await waitForHealth(url, server);
      const request = await runFixture("request", "./sample-ticket.json", url);
      expect(JSON.parse(request.stdout)).toEqual({
        category: "authentication",
        priority: "high",
        summary: "Customer cannot sign in after resetting their password.",
      });
      expect(request.stderr).toContain("Deployed support ticket triage complete.");
      expect(serverStderr).toContain("Support ticket triage succeeded.");
    } finally {
      server.kill("SIGTERM");
      if (server.exitCode === null) await once(server, "exit");
    }

    await expect(access(join(fixtureRoot, "agent"))).rejects.toMatchObject({ code: "ENOENT" });
  });
});
