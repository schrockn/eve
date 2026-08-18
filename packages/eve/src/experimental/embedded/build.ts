import { resolve } from "node:path";

import { buildApplicationFromResolvedRoot } from "#internal/nitro/host/build-application.js";
import { startProductionServer } from "#internal/nitro/host/start-production-server.js";
import type { ProductionServerHandle } from "#internal/nitro/host/types.js";
import { compileEmbeddedAgent } from "./compile.js";

export interface BuildEmbeddedApplicationInput {
  readonly appRoot: string;
  readonly entrypoint: string;
  readonly skipVercelSandboxPrewarm?: boolean;
}

export interface BuildEmbeddedApplicationResult {
  readonly outputDirectory: string;
}

export interface StartEmbeddedApplicationInput {
  readonly appRoot: string;
  readonly host?: string;
  readonly port?: number;
}

export type EmbeddedApplicationServer = ProductionServerHandle;

export async function buildEmbeddedApplication(
  input: BuildEmbeddedApplicationInput,
): Promise<BuildEmbeddedApplicationResult> {
  const appRoot = resolve(input.appRoot);
  const outputDirectory = await buildApplicationFromResolvedRoot(
    appRoot,
    {
      skipVercelSandboxPrewarm: input.skipVercelSandboxPrewarm ?? false,
    },
    ({ artifactLocations }) =>
      compileEmbeddedAgent({
        appRoot,
        artifactLocations,
        entrypoint: input.entrypoint,
      }),
  );

  return { outputDirectory };
}

/** Starts an embedded application's previously built production output. */
export async function startEmbeddedApplication(
  input: StartEmbeddedApplicationInput,
): Promise<EmbeddedApplicationServer> {
  return await startProductionServer(resolve(input.appRoot), {
    host: input.host,
    port: input.port,
  });
}
