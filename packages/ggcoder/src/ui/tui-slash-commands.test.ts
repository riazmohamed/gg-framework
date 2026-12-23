import { describe, expect, it, vi } from "vitest";
import {
  createTuiSlashRegistry,
  formatTuiHelp,
  isRegistryCommand,
  resolveModelTarget,
} from "./tui-slash-commands.js";
import { handleUiSlashCommand } from "./submit-slash-commands.js";
import {
  HANDOFF_NOT_SAVED,
  PEW2_MISSING,
  PEW2_SILENT,
  handoffArgs,
  handoffToPhone,
  phoneExitFooter,
  readHandoffAnswer,
} from "./phone-handoff.js";
import type { CustomCommand } from "@abukhaled/gg-engine/internal/core/custom-commands.js";

describe("TUI slash registry", () => {
  const registry = createTuiSlashRegistry();

  it("exposes the shared commands the terminal app used to drop", () => {
    for (const input of ["/settings", "/session", "/new", "/add-dir ../x", "/remove-dir"]) {
      expect(isRegistryCommand(registry, input), input).toBe(true);
    }
  });

  it("leaves the commands App.tsx owns to App.tsx", () => {
    for (const input of [
      "/model",
      "/model openai:gpt-6.1-sol",
      "/compact",
      "/quit",
      "/rewind",
      "/branch",
      "/branches",
      "/help",
    ]) {
      expect(isRegistryCommand(registry, input), input).toBe(false);
    }
    expect(isRegistryCommand(registry, "plain text")).toBe(false);
    expect(isRegistryCommand(registry, "/not-a-command")).toBe(false);
  });

  it("lists every reachable command and the shortcuts in /help", () => {
    const custom: CustomCommand[] = [
      { name: "ship", description: "Ship it", prompt: "", filePath: "", source: "project" },
      { name: "init", description: "Shadowed", prompt: "", filePath: "", source: "project" },
    ];
    const help = formatTuiHelp(
      registry,
      [{ name: "init", aliases: [], description: "Generate CLAUDE.md", prompt: "" }],
      custom,
    );
    expect(help).toContain("/compact [focus]");
    expect(help).toContain("/add-dir [path]");
    expect(help).toContain("/settings [key] [value]");
    expect(help).toContain("/ship");
    expect(help).not.toContain("Shadowed");
    expect(help).toContain("Keyboard shortcuts");
    expect(help).toContain("Shift+Tab");
  });
});

describe("handleUiSlashCommand /compact", () => {
  const actions = () => ({
    openModelSelector: vi.fn(),
    switchModel: vi.fn((): string | null => null),
    showInfo: vi.fn(),
    compactConversation: vi.fn(async () => {}),
    quit: vi.fn(),
    clearSession: vi.fn(),
    openThemeSelector: vi.fn(),
    toggleMarkdown: vi.fn(),
    clearApprovedPlan: vi.fn(),
    handToPhone: vi.fn(async () => {}),
  });

  it("passes the focus text through", async () => {
    const a = actions();
    expect(await handleUiSlashCommand("/compact the auth refactor", a)).toBe(true);
    expect(a.compactConversation).toHaveBeenCalledWith("the auth refactor");
  });

  it("compacts without a focus for the bare command and its alias", async () => {
    for (const input of ["/compact", "/c"]) {
      const a = actions();
      expect(await handleUiSlashCommand(input, a)).toBe(true);
      expect(a.compactConversation).toHaveBeenCalledWith(undefined);
    }
  });

  it("does not treat other words starting with /c as compaction", async () => {
    const a = actions();
    expect(await handleUiSlashCommand("/clearplan", a)).toBe(true);
    expect(a.compactConversation).not.toHaveBeenCalled();
    expect(await handleUiSlashCommand("/config", actions())).toBe(false);
  });
});

describe("/model <target>", () => {
  const models = [
    { provider: "anthropic", id: "claude-opus-5-5" },
    { provider: "openai", id: "gpt-6.1-sol" },
  ];

  it("resolves provider:model and bare ids, and rejects unknown ones", () => {
    expect(resolveModelTarget("openai:gpt-6.1-sol", models)).toBe("openai:gpt-6.1-sol");
    expect(resolveModelTarget("claude-opus-5-5", models)).toBe("anthropic:claude-opus-5-5");
    expect(resolveModelTarget("anthropic:gpt-6.1-sol", models)).toBeNull();
    expect(resolveModelTarget("nope", models)).toBeNull();
  });

  it("opens the picker without args and switches directly with one", async () => {
    const open = vi.fn();
    const switchModel = vi.fn((): string | null => null);
    const base = {
      openModelSelector: open,
      switchModel,
      showInfo: vi.fn(),
      compactConversation: vi.fn(async () => {}),
      quit: vi.fn(),
      clearSession: vi.fn(),
      openThemeSelector: vi.fn(),
      toggleMarkdown: vi.fn(),
      clearApprovedPlan: vi.fn(),
      handToPhone: vi.fn(async () => {}),
    };
    await handleUiSlashCommand("/model", base);
    expect(open).toHaveBeenCalledTimes(1);
    await handleUiSlashCommand("/m openai:gpt-6.1-sol", base);
    expect(switchModel).toHaveBeenCalledWith("openai:gpt-6.1-sol");
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("/phone", () => {
  const actions = () => ({
    openModelSelector: vi.fn(),
    switchModel: vi.fn((): string | null => null),
    showInfo: vi.fn(),
    compactConversation: vi.fn(async () => {}),
    quit: vi.fn(),
    clearSession: vi.fn(),
    openThemeSelector: vi.fn(),
    toggleMarkdown: vi.fn(),
    clearApprovedPlan: vi.fn(),
    handToPhone: vi.fn(async () => {}),
  });

  it("hands the chat over, and is waited for before the next thing runs", async () => {
    const a = actions();
    let finished = false;
    a.handToPhone.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      finished = true;
    });
    expect(await handleUiSlashCommand("/phone", a)).toBe(true);
    expect(a.handToPhone).toHaveBeenCalledTimes(1);
    expect(finished).toBe(true);
    // It never quits by itself: the app does, once the reply has ended.
    expect(a.quit).not.toHaveBeenCalled();
  });

  it("is only the bare command: words after it, or near it, go on as before", async () => {
    for (const input of ["/phone now", "/phones", "/p", "phone"]) {
      const a = actions();
      expect(await handleUiSlashCommand(input, a), input).toBe(false);
      expect(a.handToPhone).not.toHaveBeenCalled();
    }
    // And the commands beside it are untouched.
    const a = actions();
    expect(await handleUiSlashCommand("/quit", a)).toBe(true);
    expect(a.quit).toHaveBeenCalledTimes(1);
    expect(a.handToPhone).not.toHaveBeenCalled();
  });

  it("is listed in /help, and stays out of the shared registry", () => {
    const registry = createTuiSlashRegistry();
    expect(formatTuiHelp(registry, [], [])).toContain("/phone");
    expect(isRegistryCommand(registry, "/phone")).toBe(false);
  });

  it("asks pew2 by the chat's id and folder, naming this process only mid-reply", () => {
    expect(handoffArgs({ sessionId: "abc", cwd: "/Users/me/my project" })).toEqual([
      "handoff",
      "--session",
      "abc",
      "--cwd",
      "/Users/me/my project",
      "--json",
    ]);
    expect(handoffArgs({ sessionId: "abc", cwd: "/w", pid: 4242 })).toEqual([
      "handoff",
      "--session",
      "abc",
      "--cwd",
      "/w",
      "--pid",
      "4242",
      "--json",
    ]);
  });

  it("shows pew2's own words, for a yes and for a refusal", async () => {
    const run = vi.fn(async () => ({
      stdout: '{"ok":true,"message":"Handed to your phone. Carry on there."}\n',
    }));
    expect(await handoffToPhone({ sessionId: "abc", cwd: "/w" }, run)).toEqual({
      ok: true,
      message: "Handed to your phone. Carry on there.",
    });
    expect(run).toHaveBeenCalledWith(handoffArgs({ sessionId: "abc", cwd: "/w" }));
    // pew2 exits 1 on a refusal and still prints why.
    expect(
      readHandoffAnswer({ stdout: '{"ok":false,"message":"pew2 can\'t find that chat."}\n' }),
    ).toEqual({ ok: false, message: "pew2 can't find that chat." });
    // Anything printed before the answer is not the answer.
    expect(readHandoffAnswer({ stdout: 'warming up\n{"ok":true,"message":"Done."}\n' })).toEqual({
      ok: true,
      message: "Done.",
    });
  });

  it("says so when pew2 is missing, silent or talking nonsense, and never throws", async () => {
    expect(readHandoffAnswer({ stdout: "", code: "ENOENT" })).toEqual({
      ok: false,
      message: PEW2_MISSING,
    });
    for (const stdout of ["", "not json", "[]", '{"ok":true}', '{"ok":true,"message":"  "}']) {
      expect(readHandoffAnswer({ stdout }), stdout).toEqual({ ok: false, message: PEW2_SILENT });
    }
    // "ok" must be exactly true: a vague yes is a no.
    expect(readHandoffAnswer({ stdout: '{"ok":"yes","message":"Maybe."}' })).toEqual({
      ok: false,
      message: "Maybe.",
    });
    const broken = vi.fn(async () => {
      throw new Error("spawn failed");
    });
    expect(await handoffToPhone({ sessionId: "abc", cwd: "/w" }, broken)).toEqual({
      ok: false,
      message: PEW2_SILENT,
    });
  });

  it("leaves a way back on the screen it exits with", () => {
    expect(phoneExitFooter("abc")).toBe(
      "Handed to your phone. To take it back here: ogcoder --resume abc",
    );
    expect(phoneExitFooter(undefined)).toBe("Handed to your phone.");
    expect(HANDOFF_NOT_SAVED).toContain("not saved");
  });
});
