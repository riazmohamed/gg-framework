// `ogcoder mcp import`: the terminal side of the desktop's "Import from your
// apps". Both read other apps' MCP configs through gg-engine's
// findForeignMcpServers and save through addServer, so the two never disagree
// about what an import brings in.
import os from "node:os";
import {
  addServer,
  DEFAULT_MCP_SERVERS,
  findForeignMcpServers,
  loadServers,
  FOREIGN_APP_LABELS,
  type ForeignMcpServer,
  type MCPScope,
  type MCPServerConfig,
} from "@abukhaled/gg-engine/internal/core/mcp/index.js";

export interface ImportRow {
  name: string;
  /** Every app that has a server under this name, in discovery order. */
  apps: string[];
  /** Already configured in OG Coder (any scope). */
  added: boolean;
  /** The first app's definition: the one an import saves. */
  server: ForeignMcpServer;
}

/** One row per server name; the first app that defines it supplies the config. */
export function importRows(found: ForeignMcpServer[], configured: Set<string>): ImportRow[] {
  const rows = new Map<string, ImportRow>();
  for (const server of found) {
    const label = FOREIGN_APP_LABELS[server.app];
    const row = rows.get(server.name);
    if (row) {
      if (!row.apps.includes(label)) row.apps.push(label);
      continue;
    }
    rows.set(server.name, {
      name: server.name,
      apps: [label],
      added: configured.has(server.name),
      server,
    });
  }
  return [...rows.values()];
}

export interface McpImportArgs {
  names: string[];
  all: boolean;
  scope: MCPScope;
}

export function parseMcpImportArgs(rest: string[]): McpImportArgs | { error: string } {
  const names: string[] = [];
  let all = false;
  let scope: MCPScope = "global";
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (arg === "--all") all = true;
    else if (arg === "--scope" || arg === "-s") {
      const value = rest[++i];
      if (value === "global" || value === "user") scope = "global";
      else if (value === "project" || value === "local") scope = "project";
      else return { error: `--scope takes global or project, not "${value ?? ""}"` };
    } else if (arg.startsWith("-")) return { error: `Unknown option: ${arg}` };
    else names.push(arg);
  }
  if (all && names.length > 0) return { error: "Give server names or --all, not both." };
  return { names, all, scope };
}

export interface McpImportDeps {
  find: () => Promise<ForeignMcpServer[]>;
  configuredNames: (cwd: string) => Promise<Set<string>>;
  add: (
    config: MCPServerConfig,
    scope: MCPScope,
    cwd: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export const defaultMcpImportDeps: McpImportDeps = {
  find: () => findForeignMcpServers(os.homedir()),
  // Built-in defaults count as added: a user server can never replace one.
  configuredNames: async (cwd) =>
    new Set([
      ...DEFAULT_MCP_SERVERS.map((s) => s.name),
      ...(await loadServers(cwd)).map((s) => s.config.name),
    ]),
  add: (config, scope, cwd) => addServer(config, scope, cwd, false),
};

export type McpImportOutcome =
  | { kind: "list"; rows: ImportRow[] }
  | {
      kind: "imported";
      scope: MCPScope;
      results: { name: string; ok: boolean; error?: string; apps?: string[] }[];
    };

/**
 * With no names and no --all, list what other apps have. Otherwise import the
 * named servers (or every one not yet added). An import never replaces a
 * server the user already has.
 */
export async function mcpImport(
  args: McpImportArgs,
  cwd: string,
  deps: McpImportDeps = defaultMcpImportDeps,
): Promise<McpImportOutcome> {
  const [found, configured] = await Promise.all([deps.find(), deps.configuredNames(cwd)]);
  const rows = importRows(found, configured);
  if (!args.all && args.names.length === 0) return { kind: "list", rows };

  const picked: { name: string; row?: ImportRow }[] = args.all
    ? rows.filter((r) => !r.added).map((row) => ({ name: row.name, row }))
    : args.names.map((name) => ({ name, row: rows.find((r) => r.name === name) }));

  const results: { name: string; ok: boolean; error?: string; apps?: string[] }[] = [];
  for (const { name, row } of picked) {
    if (!row) {
      results.push({ name, ok: false, error: "No other app has a server by that name." });
      continue;
    }
    const r = await deps.add(row.server.config, args.scope, cwd);
    results.push(
      r.ok
        ? { name, ok: true, apps: row.apps }
        : { name, ok: false, error: r.error, apps: row.apps },
    );
  }
  return { kind: "imported", scope: args.scope, results };
}
