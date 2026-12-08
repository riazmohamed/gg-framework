import type { AgentTool } from "@abukhaled/gg-agent";
import { log } from "@abukhaled/gg-core";
import type {
  MCPConnectResult,
  MCPServerConfig,
} from "@abukhaled/gg-engine/internal/core/mcp/index.js";

/**
 * The terminal's MCP servers, kept in line with mcp.json while ogcoder runs:
 * the TUI's share of upstream's "hand-edited mcp.json reaches open sessions"
 * (AgentSession.syncMcpConfigIfChanged), which the TUI's own loop never runs.
 *
 * Before each message the caller asks `syncIfChanged()`. It is one stat of the
 * config files when nothing changed; when something did, only the servers whose
 * config changed are dropped and connected again, so a live stdio server is
 * never restarted for an edit that didn't touch it. State lives here, not in
 * React, so a UI remount (which rebuilds the App from its start-up tools) asks
 * `tools()` and gets the current set.
 */
export interface McpLiveDeps {
  connect: (configs: MCPServerConfig[]) => Promise<MCPConnectResult[]>;
  disconnect: (name: string) => Promise<void>;
  /** The servers this session should have now: provider defaults plus both mcp.json files. */
  resolveServers: () => Promise<MCPServerConfig[]>;
  /** Changes whenever a file that decides the server set changes (mtime + size). */
  readStamp: () => Promise<string>;
}

export interface McpLiveConfig {
  /** First connect; later calls return the same promise. */
  connectInitial(): Promise<AgentTool[]>;
  /** The full MCP tool set when the config changed since the last read, else null. */
  syncIfChanged(): Promise<AgentTool[] | null>;
  /** Record a full reconnect done elsewhere (the provider switch's Z.AI flip). */
  adopt(servers: MCPServerConfig[], results: MCPConnectResult[]): void;
  /** Every MCP tool currently connected. */
  tools(): AgentTool[];
}

export function createMcpLiveConfig(deps: McpLiveDeps): McpLiveConfig {
  const configs = new Map<string, string>();
  const toolsByServer = new Map<string, AgentTool[]>();
  let stamp: string | undefined;
  let started = false;
  let initial: Promise<AgentTool[]> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  const all = (): AgentTool[] => [...toolsByServer.values()].flat();

  const record = (servers: MCPServerConfig[], results: MCPConnectResult[]): void => {
    configs.clear();
    toolsByServer.clear();
    for (const server of servers) configs.set(server.name, JSON.stringify(server));
    for (const result of results) toolsByServer.set(result.name, result.tools);
  };

  const sync = async (): Promise<AgentTool[] | null> => {
    // Never wait on the startup connect: a slow server must not hold up a message.
    if (!started) return null;
    const now = await deps.readStamp();
    if (now === stamp) return null;
    stamp = now;
    const servers = await deps.resolveServers();
    const wanted = new Map(servers.map((s) => [s.name, s]));
    let changed = false;
    for (const name of new Set([...wanted.keys(), ...configs.keys()])) {
      const config = wanted.get(name);
      const json = config ? JSON.stringify(config) : undefined;
      // Unchanged (even if it failed to connect): never reconnect it per message.
      if (json === configs.get(name)) continue;
      changed = true;
      if (configs.has(name)) await deps.disconnect(name);
      configs.delete(name);
      toolsByServer.delete(name);
      if (!config || !json) {
        log("INFO", "mcp", `MCP server removed: ${name}`);
        continue;
      }
      configs.set(name, json);
      const results = await deps.connect([config]);
      toolsByServer.set(
        name,
        results.flatMap((r) => r.tools),
      );
      const failed = results.find((r) => !r.ok);
      log(
        failed ? "WARN" : "INFO",
        "mcp",
        failed
          ? `MCP server ${name} failed to connect: ${failed.error ?? "unknown error"}`
          : `MCP server ${name} connected from edited config`,
      );
    }
    return changed ? all() : null;
  };

  return {
    connectInitial() {
      initial ??= (async () => {
        try {
          stamp = await deps.readStamp();
          const servers = await deps.resolveServers();
          record(servers, await deps.connect(servers));
          return all();
        } finally {
          started = true;
        }
      })();
      return initial;
    },
    syncIfChanged() {
      // One at a time: two quick messages must not connect the same server twice.
      const run = queue.then(sync).catch((err: unknown) => {
        log("WARN", "mcp", "MCP config resync failed", {
          message: err instanceof Error ? err.message : String(err),
        });
        return null;
      });
      queue = run;
      return run;
    },
    adopt(servers, results) {
      record(servers, results);
    },
    tools: all,
  };
}
