import { useCachedPromise } from "@raycast/utils";
import { type DependencyList, type RefObject, useMemo, useRef } from "react";

import { isToolMissing } from "./mcp";
import { cacheScope, t3 } from "./t3";
import type { Capabilities, Environment, EnvironmentInfo, EnvironmentLink, Project } from "./types";

type Options = { execute?: boolean; keepPreviousData?: boolean };

/**
 * useCachedPromise keyed by the server and sign-in. Each result records the sign-in it was read
 * under and is hidden once that sign-in ends, even where `keepPreviousData` would carry it over.
 */
export function useScoped<Args extends DependencyList, T>(
  /** Names the read in the cache key; every caller shares this one useCachedPromise function. */
  name: string,
  fetch: (...args: Args) => Promise<T>,
  args: Args,
  options: Options & { abortable?: RefObject<AbortController | null> } = {},
) {
  const scope = cacheScope();
  const result = useCachedPromise(
    async (readScope: string, _name: string, json: string) => ({
      scope: readScope,
      value: await fetch(...(JSON.parse(json) as Args)),
    }),
    [scope, name, JSON.stringify(args)],
    {
      keepPreviousData: options.keepPreviousData ?? true,
      execute: options.execute ?? true,
      abortable: options.abortable,
    },
  );
  return { ...result, data: result.data?.scope === scope ? result.data.value : undefined };
}

/**
 * A cached tool call: lists open instantly from the last result, then refresh. The cache key
 * includes the server and sign-in, so neither another server nor a signed-out session shows here.
 */
export function useT3<T>(tool: string, args: Record<string, unknown> = {}, options: Options = {}) {
  return useScoped(tool, (input: Record<string, unknown>) => t3<T>(tool, input), [args], options);
}

async function readLinks() {
  try {
    return (await t3<{ links: EnvironmentLink[] }>("t3_environment_links")).links;
  } catch (error) {
    if (isToolMissing(error)) return [];
    throw error;
  }
}

export function useEnvironments() {
  const server = useT3<EnvironmentInfo>("t3_environment_read");
  const links = useScoped("environment-links", readLinks, []);
  const local = server.data;
  const environments: Environment[] = [];
  if (local && links.data) {
    environments.push({ environmentId: local.environmentId, label: local.label, local: true });
    for (const link of links.data) {
      environments.push({ environmentId: link.environmentId, label: link.label, local: false, link });
    }
  }
  return {
    server,
    // Lists can read local rows before the machine picker has its complete set of targets.
    localEnvironmentId: local?.environmentId,
    environments,
    isLoading: server.isLoading || (!server.error && links.isLoading),
    error: server.error ?? links.error,
    revalidate: () => Promise.all([server.revalidate(), links.revalidate()]),
  };
}

type WireProject = Omit<Project, "pinned" | "archived"> & { pinnedAt?: string | null; archivedAt?: string | null };

function projectForCache(project: WireProject): WireProject {
  const { id, title, workspaceRoot, pinnedAt, archivedAt, repositoryIdentity, defaultModelSelection } = project;
  return {
    id,
    title,
    workspaceRoot,
    pinnedAt,
    archivedAt,
    repositoryIdentity: repositoryIdentity && { canonicalKey: repositoryIdentity.canonicalKey },
    defaultModelSelection,
  };
}

export function useProjects(env: Record<string, unknown>, options: Options = {}) {
  const abortable = useRef<AbortController | null>(null);
  const result = useScoped(
    "projects",
    async (args: Record<string, unknown>) => {
      const signal = abortable.current?.signal;
      // The server pages at 100; a missing project must mean deleted, not past the first page.
      const projects: WireProject[] = [];
      let cursor: number | null | undefined;
      for (let page = 0; page < 50 && cursor !== null; page++) {
        signal?.throwIfAborted();
        const result = await t3<{ projects: WireProject[]; nextCursor: number | null }>("t3_project_list", {
          ...args,
          limit: 100,
          ...(cursor === undefined ? {} : { cursor }),
        });
        projects.push(...result.projects.map(projectForCache));
        cursor = result.nextCursor;
      }
      return { projects };
    },
    [env],
    { ...options, abortable },
  );
  const rows = result.data?.projects;
  const projects = useMemo<Project[]>(
    () =>
      (rows ?? []).map((project) => ({
        ...project,
        pinned: Boolean(project.pinnedAt),
        archived: Boolean(project.archivedAt),
      })),
    [rows],
  );
  return { ...result, projects };
}

export function useCapabilities(env: Record<string, unknown>, search: string, options: Options = {}) {
  return useT3<Capabilities>(
    "orchestrator_capabilities",
    { ...env, ...(search.trim() ? { search: search.trim() } : {}) },
    options,
  );
}
