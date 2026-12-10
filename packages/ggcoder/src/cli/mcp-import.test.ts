import { describe, expect, it, vi } from "vitest";
import type { ForeignMcpServer } from "@abukhaled/gg-engine/internal/core/mcp/index.js";
import { importRows, mcpImport, parseMcpImportArgs, type McpImportDeps } from "./mcp-import.js";

const notion: ForeignMcpServer = {
  app: "claude-code",
  name: "notion",
  config: { name: "notion", url: "https://mcp.notion.com/mcp", transport: "http" },
  source: "/home/.claude.json",
};
const notionCursor: ForeignMcpServer = {
  ...notion,
  app: "cursor",
  config: { name: "notion", url: "https://other.example/mcp", transport: "http" },
  source: "/home/.cursor/mcp.json",
};
const airtable: ForeignMcpServer = {
  app: "gemini",
  name: "airtable",
  config: { name: "airtable", command: "npx", args: ["-y", "airtable-mcp-server"] },
  source: "/home/.gemini/settings.json",
};

function deps(configured: string[] = []): McpImportDeps & { add: ReturnType<typeof vi.fn> } {
  return {
    find: async () => [notion, notionCursor, airtable],
    configuredNames: async () => new Set(configured),
    add: vi.fn(async () => ({ ok: true as const })),
  };
}

describe("importRows", () => {
  it("lists each name once, the first app's config winning", () => {
    const rows = importRows([notion, notionCursor, airtable], new Set(["airtable"]));
    expect(rows.map((r) => [r.name, r.apps, r.added])).toEqual([
      ["notion", ["Claude Code", "Cursor"], false],
      ["airtable", ["Gemini CLI"], true],
    ]);
    expect(rows[0]!.server.config.url).toBe("https://mcp.notion.com/mcp");
  });
});

describe("parseMcpImportArgs", () => {
  it("reads names, --all and --scope", () => {
    expect(parseMcpImportArgs(["notion", "-s", "project"])).toEqual({
      names: ["notion"],
      all: false,
      scope: "project",
    });
    expect(parseMcpImportArgs(["--all"])).toEqual({ names: [], all: true, scope: "global" });
  });

  it("refuses names with --all, a bad scope and unknown flags", () => {
    expect(parseMcpImportArgs(["--all", "notion"])).toHaveProperty("error");
    expect(parseMcpImportArgs(["--scope", "team"])).toHaveProperty("error");
    expect(parseMcpImportArgs(["--force"])).toHaveProperty("error");
  });
});

describe("mcpImport", () => {
  it("lists without saving when no names are given", async () => {
    const d = deps();
    const out = await mcpImport({ names: [], all: false, scope: "global" }, "/repo", d);
    expect(out.kind).toBe("list");
    expect(d.add).not.toHaveBeenCalled();
  });

  it("--all imports only servers not already added, never overwriting", async () => {
    const d = deps(["airtable"]);
    const out = await mcpImport({ names: [], all: true, scope: "project" }, "/repo", d);
    expect(d.add).toHaveBeenCalledTimes(1);
    expect(d.add).toHaveBeenCalledWith(notion.config, "project", "/repo");
    expect(out).toEqual({
      kind: "imported",
      scope: "project",
      results: [{ name: "notion", ok: true, apps: ["Claude Code", "Cursor"] }],
    });
  });

  it("reports an unknown name and a failed save per server", async () => {
    const d = deps();
    d.add.mockResolvedValueOnce({ ok: false, error: 'Server "notion" already exists' });
    const out = await mcpImport(
      { names: ["notion", "ghost"], all: false, scope: "global" },
      "/r",
      d,
    );
    expect(out.kind === "imported" && out.results.map((r) => [r.name, r.ok])).toEqual([
      ["notion", false],
      ["ghost", false],
    ]);
  });
});
