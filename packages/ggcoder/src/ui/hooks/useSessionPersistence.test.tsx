import fs, { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { render } from "ink";
import { expect, it, vi } from "vitest";
import type { Message } from "@abukhaled/gg-ai";
import { IMPLEMENT_PLAN_PROMPT } from "@abukhaled/gg-engine/internal/core/plan-handoff.js";
import { SessionManager } from "@abukhaled/gg-engine/internal/core/session-manager.js";
import { useFakeHome } from "@abukhaled/gg-engine/internal/test-support/fake-home.js";
import { restoreTerminalHistory } from "../../cli.js";
import { createSessionStats } from "../session-summary.js";
import { useSessionPersistence } from "./useSessionPersistence.js";

it("keeps one terminal conversation across compaction, plan approval and resume", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gg-terminal-session-"));
  const restoreHome = useFakeHome(home);
  const manager = new SessionManager(path.join(home, "sessions"));
  const cwd = path.join(home, "project");
  const original = await manager.create(cwd, "anthropic", "test");
  const sessionPathRef = { current: original.path };
  const messagesRef = {
    current: [
      { role: "system", content: "sys" },
      { role: "user", content: "Organize my library" },
      { role: "assistant", content: "By decade?" },
    ] as Message[],
  };
  const store = {
    messages: messagesRef.current,
    sessionId: original.id,
    sessionPath: original.path,
  };
  let api!: ReturnType<typeof useSessionPersistence>;
  function Harness() {
    api = useSessionPersistence({
      sessionManagerRef: { current: manager },
      sessionPathRef,
      sessionStatsRef: { current: createSessionStats({ sessionId: original.id }) },
      persistedIndexRef: { current: 1 },
      messagesRef,
      turnMetricsRef: { current: [] },
      cwdRef: { current: cwd },
      currentProvider: "anthropic",
      currentModel: "test",
      sessionStore: store,
    });
    return null;
  }
  const app = render(<Harness />, { patchConsole: false });
  try {
    await vi.waitFor(() => expect(api).toBeDefined());
    const append = fs.appendFile;
    const fail = vi
      .spyOn(fs, "appendFile")
      .mockImplementationOnce(append)
      .mockRejectedValueOnce(new Error("write failed"));
    try {
      await expect(api.persistCheckpoint({ kind: "plan", messages: [] })).rejects.toThrow(
        "write failed",
      );
    } finally {
      fail.mockRestore();
    }
    expect(sessionPathRef.current).toBe(original.path);
    const flushing = api.persistNewMessages();
    const request: Message = { role: "user", content: "Yes" };
    messagesRef.current.push(request);
    const compacted: Message[] = [
      messagesRef.current[0]!,
      { role: "user", content: "[Previous conversation summary]\ninternal" },
      request,
    ];
    await api.persistCheckpoint({ kind: "compaction", messages: compacted, retainedCount: 1 });
    await flushing;
    const middle = await manager.load(original.path);
    expect(middle.header).toMatchObject({ parentSessionId: original.id, retainedMessageCount: 1 });
    expect(manager.getMessages(middle.entries)).toEqual(compacted.slice(1));
    messagesRef.current = [...compacted, { role: "assistant", content: "Here is the plan." }];
    const fresh: Message[] = [{ role: "system", content: "approved plan" }];
    await api.persistCheckpoint({ kind: "plan", messages: fresh });
    expect(store.messages).toEqual(fresh);
    messagesRef.current = [
      ...fresh,
      { role: "user", content: IMPLEMENT_PLAN_PROMPT },
      { role: "assistant", content: "Finished." },
    ];
    await api.persistNewMessages();

    expect(await manager.list(cwd)).toMatchObject([
      { path: store.sessionPath, preview: "Organize my library" },
    ]);
    const newest = await manager.load(original.path);
    expect(newest.header).toMatchObject({
      conversationId: original.id,
      parentSessionId: middle.header.id,
      generation: 2,
    });
    expect(manager.getMessages(newest.entries)).toEqual(messagesRef.current.slice(1));
    const selected = newest.entries.find(
      (entry) => entry.type === "message" && entry.message.role === "assistant",
    )!;
    const branch = await restoreTerminalHistory(manager, {
      ...newest,
      header: { ...newest.header, leafId: selected.id },
      entries: [
        ...newest.entries,
        {
          // @abukhaled-preserved: an unlinked (parentId null) row is a TUI
          // write under the mixed-writer read, so the abandoned row here is a
          // real side branch off an earlier entry.
          type: "message",
          id: "other",
          parentId: newest.entries[0]!.id,
          timestamp: new Date().toISOString(),
          message: { role: "assistant", content: "abandoned" },
        },
      ],
    });
    expect(branch).not.toContainEqual(expect.objectContaining({ text: "abandoned" }));
    expect(branch).toContainEqual(expect.objectContaining({ text: "Finished." }));
    expect(await restoreTerminalHistory(manager, newest)).toMatchObject([
      { kind: "user", text: "Organize my library" },
      { kind: "assistant", text: "By decade?" },
      { kind: "user", text: "Yes" },
      { kind: "assistant", text: "Here is the plan." },
      { kind: "plan_event", event: "approved" },
      { kind: "assistant", text: "Finished." },
      { kind: "info" },
    ]);
  } finally {
    app.unmount();
    restoreHome();
    await rm(home, { recursive: true, force: true });
  }
});

// ── Saving as the reply goes ────────────────────────────────

const toolCall: Message = {
  role: "assistant",
  content: [
    { type: "text", text: "Looking." },
    { type: "tool_call", id: "call_1", name: "bash", args: { command: "ls" } },
  ],
};
const toolResult: Message = {
  role: "tool",
  content: [{ type: "tool_result", toolCallId: "call_1", content: "a.txt" }],
};

/** One terminal chat on disk, and the App's save as the test drives it. */
async function mountChat(manager: SessionManager, cwd: string, sessionPath: string, id: string) {
  const messagesRef = { current: [{ role: "system", content: "sys" }] as Message[] };
  // As App.tsx starts it: everything already in memory counts as saved.
  const persistedIndexRef = { current: messagesRef.current.length };
  let api!: ReturnType<typeof useSessionPersistence>;
  function Harness() {
    api = useSessionPersistence({
      sessionManagerRef: { current: manager },
      sessionPathRef: { current: sessionPath },
      sessionStatsRef: { current: createSessionStats({ sessionId: id }) },
      persistedIndexRef,
      messagesRef,
      turnMetricsRef: { current: [] },
      cwdRef: { current: cwd },
      currentProvider: "anthropic",
      currentModel: "test",
    });
    return null;
  }
  const app = render(<Harness />, { patchConsole: false });
  await vi.waitFor(() => expect(api).toBeDefined());
  return {
    messagesRef,
    persistedIndexRef,
    save: () => api.persistNewMessages(),
    onDisk: async () => manager.getMessages((await manager.load(sessionPath)).entries),
    unmount: () => app.unmount(),
  };
}

it("saves a reply as it goes: the prompt when sent, then each step, each row once", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gg-terminal-steps-"));
  const restoreHome = useFakeHome(home);
  const manager = new SessionManager(path.join(home, "sessions"));
  const cwd = path.join(home, "project");
  const session = await manager.create(cwd, "anthropic", "test");
  const chat = await mountChat(manager, cwd, session.path, session.id);
  try {
    // A chat nobody has typed into is left out of `ogcoder acp`'s list.
    expect(await manager.listSummaries(cwd)).toMatchObject([{ hasMessages: false }]);

    // The prompt is sent: on disk before the model has answered anything.
    const prompt: Message = { role: "user", content: "Run the tests" };
    chat.messagesRef.current.push(prompt);
    await chat.save();
    expect(await chat.onDisk()).toEqual([prompt]);
    expect(await manager.listSummaries(cwd)).toMatchObject([
      { hasMessages: true, preview: "Run the tests" },
    ]);

    // The step's reply, then its tool results, with a save overlapping each
    // (turn end, checkpoint and a third for good measure). Nothing awaited
    // between them, as in the terminal.
    chat.messagesRef.current.push(toolCall);
    const atTurnEnd = chat.save();
    chat.messagesRef.current.push(toolResult);
    const atCheckpoint = chat.save();
    const again = chat.save();
    await Promise.all([atTurnEnd, atCheckpoint, again]);
    expect(await chat.onDisk()).toEqual([prompt, toolCall, toolResult]);

    // The last step, then the save the terminal has always made when the
    // reply ends: it finds nothing left to write.
    const final: Message = { role: "assistant", content: "All 12 pass." };
    chat.messagesRef.current.push(final);
    await chat.save();
    await chat.save();
    expect(await chat.onDisk()).toEqual([prompt, toolCall, toolResult, final]);
    expect(chat.persistedIndexRef.current).toBe(chat.messagesRef.current.length);
    const rows = (await manager.load(session.path)).entries.filter((e) => e.type === "message");
    expect(rows).toHaveLength(4);
  } finally {
    chat.unmount();
    restoreHome();
    await rm(home, { recursive: true, force: true });
  }
});

it("a save that fails mid-reply is made good by the next one, with no row twice", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gg-terminal-retry-"));
  const restoreHome = useFakeHome(home);
  const manager = new SessionManager(path.join(home, "sessions"));
  const cwd = path.join(home, "project");
  const session = await manager.create(cwd, "anthropic", "test");
  const chat = await mountChat(manager, cwd, session.path, session.id);
  try {
    const prompt: Message = { role: "user", content: "Run the tests" };
    chat.messagesRef.current.push(prompt, toolCall);
    const append = fs.appendFile;
    const fail = vi
      .spyOn(fs, "appendFile")
      .mockImplementationOnce(append)
      .mockRejectedValueOnce(new Error("disk full"));
    try {
      await expect(chat.save()).rejects.toThrow("disk full");
    } finally {
      fail.mockRestore();
    }
    expect(await chat.onDisk()).toMatchObject([prompt]);

    chat.messagesRef.current.push(toolResult);
    await chat.save();
    expect(await chat.onDisk()).toEqual([prompt, toolCall, toolResult]);
  } finally {
    chat.unmount();
    restoreHome();
    await rm(home, { recursive: true, force: true });
  }
});

it("a chat cut off after a tool call still resumes, and carries on", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gg-terminal-cut-"));
  const restoreHome = useFakeHome(home);
  const manager = new SessionManager(path.join(home, "sessions"));
  const cwd = path.join(home, "project");
  const session = await manager.create(cwd, "anthropic", "test");
  const prompt: Message = { role: "user", content: "Run the tests" };
  const first = await mountChat(manager, cwd, session.path, session.id);
  let second: Awaited<ReturnType<typeof mountChat>> | undefined;
  try {
    // The terminal dies while the tool runs: its call is saved, no result is.
    first.messagesRef.current.push(prompt);
    await first.save();
    first.messagesRef.current.push(toolCall);
    await first.save();
    first.unmount();

    // Reopened: the call is paired with an "outcome unknown" result, so the
    // provider accepts the history and the model is told not to assume.
    const loaded = await manager.load(session.path);
    const resumed = manager.getMessages(loaded.entries);
    expect(resumed).toMatchObject([
      prompt,
      toolCall,
      { role: "tool", content: [{ type: "tool_result", toolCallId: "call_1", isError: true }] },
    ]);
    expect(await restoreTerminalHistory(manager, loaded)).toContainEqual(
      expect.objectContaining({ kind: "user", text: "Run the tests" }),
    );

    // Carrying on from there saves only what is new.
    second = await mountChat(manager, cwd, session.path, session.id);
    second.messagesRef.current.push(...resumed);
    second.persistedIndexRef.current = second.messagesRef.current.length;
    const next: Message = { role: "user", content: "Carry on" };
    const done: Message = { role: "assistant", content: "Done." };
    second.messagesRef.current.push(next);
    await second.save();
    second.messagesRef.current.push(done);
    await second.save();

    const reloaded = manager.getMessages((await manager.load(session.path)).entries);
    expect(reloaded.map((m) => m.role)).toEqual(["user", "assistant", "tool", "user", "assistant"]);
    expect(reloaded.slice(-2)).toEqual([next, done]);
    expect(reloaded[2]).toMatchObject({ content: [{ toolCallId: "call_1", isError: true }] });
  } finally {
    first.unmount();
    second?.unmount();
    restoreHome();
    await rm(home, { recursive: true, force: true });
  }
});
