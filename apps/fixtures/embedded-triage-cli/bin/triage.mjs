#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildEmbeddedApplication,
  createEmbeddedLocalExecutor,
  startEmbeddedApplication,
} from "eve/embedded";
import { Client } from "eve/client";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entrypoint = "embedded-agent.mjs";
const help = `Usage: embedded-triage <command>

Commands:
  run <ticket.json>              Triage a ticket with the embedded local executor
  build                          Build the production application
  serve [port]                   Serve the built application locally (default: 3000)
  request <ticket.json> [url]    Triage a ticket through the served HTTP application

Options:
  -h, --help                     Show this help message`;
const [command, argument, secondArgument, ...extraArguments] = process.argv.slice(2);

try {
  if ((command === "-h" || command === "--help") && argument === undefined) {
    console.log(help);
  } else if (
    command === "run" &&
    argument !== undefined &&
    secondArgument === undefined &&
    extraArguments.length === 0
  ) {
    await runTicket(argument);
  } else if (command === "build" && argument === undefined) {
    await buildApplication();
  } else if (command === "serve" && secondArgument === undefined && extraArguments.length === 0) {
    await serveApplication(argument);
  } else if (command === "request" && argument !== undefined && extraArguments.length === 0) {
    await requestTicket(argument, secondArgument);
  } else {
    throw new Error(`${help}\n\nRun "embedded-triage --help" for usage information.`);
  }
} catch (error) {
  console.error(`Ticket triage failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

async function runTicket(ticketPath) {
  const ticket = await readTicket(ticketPath);

  console.error("Triaging support ticket...");
  const executor = await createEmbeddedLocalExecutor({ appRoot, entrypoint });
  try {
    const completed = await executor.run({ input: ticket });
    process.stdout.write(`${JSON.stringify(completed.result, null, 2)}\n`);
    console.error("Support ticket triage complete.");
  } finally {
    await executor.close();
  }
}

async function buildApplication() {
  console.error("Building support triage application...");
  const built = await buildEmbeddedApplication({ appRoot, entrypoint });
  process.stdout.write(`${built.outputDirectory}\n`);
  console.error("Support triage application build complete.");
}

async function serveApplication(portArgument) {
  const port = portArgument === undefined ? 3000 : Number(portArgument);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error("The port must be an integer from 0 through 65535.");
  }

  process.env.EVE_DEV = "1";
  const server = await startEmbeddedApplication({ appRoot, host: "127.0.0.1", port });
  console.error(`Support triage application listening at ${server.url}`);
  await waitForServerShutdown(server);
}

async function requestTicket(ticketPath, url = "http://127.0.0.1:3000") {
  const ticket = await readTicket(ticketPath);
  console.error(`Sending support ticket to ${url}...`);
  const client = new Client({ host: url });
  const response = await client.fetch("/eve/v1/session", {
    body: JSON.stringify({ message: JSON.stringify(ticket), mode: "task" }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(`The deployed application rejected the ticket (${response.status}).`);
  }
  const payload = await response.json();
  if (typeof payload.sessionId !== "string") {
    throw new Error("The deployed application did not return a session ID.");
  }

  let result;
  let status = "nonterminal";
  for await (const event of client.sessions.attach(payload.sessionId).stream()) {
    if (event.type === "result.completed") result = event.data.result;
    if (event.type === "session.completed") status = "completed";
    if (event.type === "session.failed") status = "failed";
  }
  if (status !== "completed" || result === undefined) {
    throw new Error(`The deployed task ended with status ${status}.`);
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  console.error("Deployed support ticket triage complete.");
}

async function readTicket(ticketPath) {
  const ticket = JSON.parse(await readFile(resolve(process.cwd(), ticketPath), "utf8"));
  if (typeof ticket !== "object" || ticket === null || Array.isArray(ticket)) {
    throw new Error("The ticket file must contain a JSON object.");
  }
  return ticket;
}

async function waitForServerShutdown(server) {
  let closePromise;
  const close = () => {
    closePromise ??= server.close();
  };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
  try {
    await server.wait();
    await closePromise;
  } finally {
    process.off("SIGINT", close);
    process.off("SIGTERM", close);
  }
}
