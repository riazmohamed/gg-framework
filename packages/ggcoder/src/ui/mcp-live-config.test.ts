import { describe, expect, it, vi } from "vitest";
import type { AgentTool } from "@abukhaled/gg-agent";
import type {
  MCPConnectResult,
  MCPServerConfig,
} from "@abukhaled/gg-engine/internal/core/mcp/index.js";
import { createMcpLiveConfig } from "./mcp-live-config.js";

const tool = (server: string, name: string) =>
  ({ name: `mcp__${server}__${name}` }) as unknown as AgentTool;

function setup(initial: MCPServerConfig[]) {
  let servers = initial;
  let stamp = "1";
  const connect = vi.fn(async (configs: MCPServerConfig[]): Promise<MCPConnectResult[]> =>
    configs.map((c) => ({
      name: c.name,
      ok: c.name !== "broken",
      toolCount: 1,
      tools: c.name === "broken" ? [] : [tool(c.name, c.command ?? "t")],
      ...(c.name === "broken" ? { error: "boom" } : {}),
    })),
  );
  const disconnect = vi.fn(async (_name: string) => {});
  const live = createMcpLiveConfig({
    connect,
    disconnect,
    resolveServers: async () => servers,
    readStamp: async () => stamp,
  });
  return {
    live,
    connect,
    disconnect,
    edit(next: MCPServerConfig[]) {
      servers = next;
      stamp = String(Number(stamp) + 1);
    },
  };
}

const names = (tools: AgentTool[] | null) => tools?.map((t) => t.name);

describe("createMcpLiveConfig", () => {
  it("does nothing until the startup connect has run, or when no file changed", async () => {
    const t = setup([{ name: "a", command: "x" }]);
    t.edit([{ name: "b", command: "y" }]);
    expect(await t.live.syncIfChanged()).toBeNull();
    expect(names(await t.live.connectInitial())).toEqual(["mcp__b__y"]);
    expect(await t.live.syncIfChanged()).toBeNull();
    expect(t.connect).toHaveBeenCalledTimes(1);
  });

  it("reconnects only the servers whose config changed", async () => {
    const t = setup([
      { name: "keep", command: "k" },
      { name: "edit", command: "old" },
      { name: "drop", command: "d" },
    ]);
    await t.live.connectInitial();
    t.edit([
      { name: "keep", command: "k" },
      { name: "edit", command: "new" },
      { name: "added", command: "n" },
    ]);
    const next = await t.live.syncIfChanged();
    expect(names(next)?.sort()).toEqual(["mcp__added__n", "mcp__edit__new", "mcp__keep__k"]);
    expect(t.disconnect.mock.calls.map((c) => c[0]).sort()).toEqual(["drop", "edit"]);
    expect(
      t.connect.mock.calls
        .slice(1)
        .map((c) => (c[0] as MCPServerConfig[])[0]?.name)
        .sort(),
    ).toEqual(["added", "edit"]);
    expect(names(t.live.tools())?.sort()).toEqual(names(next)?.sort());
  });

  it("does not retry a server that failed while its config is unchanged", async () => {
    const t = setup([{ name: "broken", command: "b" }]);
    await t.live.connectInitial();
    t.edit([{ name: "broken", command: "b" }]);
    expect(await t.live.syncIfChanged()).toBeNull();
    expect(t.connect).toHaveBeenCalledTimes(1);
  });

  it("adopts a full reconnect done elsewhere", async () => {
    const t = setup([{ name: "a", command: "x" }]);
    await t.live.connectInitial();
    t.live.adopt(
      [{ name: "z", command: "q" }],
      [{ name: "z", ok: true, toolCount: 1, tools: [tool("z", "q")] }],
    );
    expect(names(t.live.tools())).toEqual(["mcp__z__q"]);
  });
});
