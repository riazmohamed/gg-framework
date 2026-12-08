import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "ink";
import { Writable } from "node:stream";
import { InputArea, type PasteInfo } from "./InputArea.js";
import { ThemeContext, loadTheme } from "../theme/theme.js";

const inputHandlers: Array<(input: string, key: Record<string, boolean>) => void> = [];

vi.mock("ink", async (importOriginal) => {
  const actual = await importOriginal<{ render: typeof render }>();
  return {
    ...actual,
    useInput: (handler: (input: string, key: Record<string, boolean>) => void) => {
      inputHandlers.push(handler);
    },
    useStdin: () => ({ internal_eventEmitter: { emit: vi.fn() } }),
  };
});

vi.mock("../hooks/useTerminalSize.js", () => ({
  useTerminalSize: () => ({ columns: 100, rows: 30 }),
}));

vi.mock("./AnimationContext.js", () => ({
  deriveFrame: () => 0,
  useFocusedAnimation: () => ({ active: false, tick: 0 }),
}));

vi.mock("@abukhaled/gg-engine/internal/utils/image.js", () => {
  const extractImagePaths = async () => ({ imagePaths: [], cleanText: "" });
  const readImageFile = async () => ({ kind: "text", fileName: "unused", content: "" });
  return {
    extractImagePaths,
    extractMediaPaths: extractImagePaths,
    getClipboardImage: async () => null,
    readImageFile,
    readMediaFile: readImageFile,
  };
});

function renderInputArea(onSubmit = vi.fn()) {
  inputHandlers.length = 0;
  let output = "";
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  }) as NodeJS.WriteStream;
  stdout.columns = 100;
  stdout.rows = 30;
  stdout.isTTY = true;
  stdout.getColorDepth = () => 24;
  const theme = loadTheme("dark");
  const result = render(
    <ThemeContext.Provider value={theme}>
      <InputArea onSubmit={onSubmit} onAbort={vi.fn()} cwd={process.cwd()} disableMouseTracking />
    </ThemeContext.Provider>,
    { stdout, patchConsole: false },
  );
  return { ...result, theme, output: () => output };
}

function enterText(text: string) {
  inputHandlers.at(-1)?.(text, {});
}

function pressEnter() {
  inputHandlers.at(-1)?.("", { return: true });
}

function stripAnsi(value: string): string {
  return value.replace(new RegExp(String.raw`\u001B\[[0-?]*[ -/]*[@-~]`, "g"), "");
}

describe("InputArea pasted slash commands", () => {
  it("keeps the slash command prefix styled while a pasted placeholder is displayed and submits the original paste", async () => {
    vi.useFakeTimers();
    const onSubmit = vi.fn();
    const { rerender, theme, output } = renderInputArea(onSubmit);

    const prefix = "/help explain ";
    const pasted = "first line\nsecond line\nthird line";
    const fullInput = prefix + pasted;

    for (const char of prefix) enterText(char);
    enterText(pasted);
    await vi.runOnlyPendingTimersAsync();
    rerender(
      <ThemeContext.Provider value={theme}>
        <InputArea onSubmit={onSubmit} onAbort={vi.fn()} cwd={process.cwd()} disableMouseTracking />
      </ThemeContext.Provider>,
    );

    await vi.waitFor(() => {
      expect(output()).toContain("/help explain [Pasted text #33 +3 lines]");
    });
    // ANSI escapes are disabled for this captured Ink stream, but this assertion
    // fails on the original regression where the placeholder dropped the prefix.
    expect(stripAnsi(output())).toContain(" > /help explain [Pasted text #33 +3 lines]");

    pressEnter();

    const expectedPaste: PasteInfo = { offset: prefix.length, length: pasted.length, lineCount: 3 };
    expect(onSubmit).toHaveBeenCalledWith(fullInput, [], expectedPaste);
    vi.useRealTimers();
  });

  it("paints the Gemini-style input background across the full input height", () => {
    const { output } = renderInputArea();

    const plain = stripAnsi(output());
    expect(plain).toContain("▄".repeat(100));
    expect(plain).toContain("▀".repeat(100));
    expect(plain).toContain(" >   Type your message or / to run a command");
  });
});

describe("InputArea $ skill picker", () => {
  const skills = [
    { name: "ui-design", description: "Design a UI" },
    { name: "durable", description: "Durable workflows" },
  ];

  function renderWithSkills(onSubmit = vi.fn()) {
    inputHandlers.length = 0;
    let output = "";
    const stdout = new Writable({
      write(chunk, _encoding, callback) {
        output += chunk.toString();
        callback();
      },
    }) as NodeJS.WriteStream;
    stdout.columns = 100;
    stdout.rows = 30;
    stdout.isTTY = true;
    stdout.getColorDepth = () => 24;
    const result = render(
      <ThemeContext.Provider value={loadTheme("dark")}>
        <InputArea
          onSubmit={onSubmit}
          onAbort={vi.fn()}
          cwd={process.cwd()}
          skills={skills}
          disableMouseTracking
        />
      </ThemeContext.Provider>,
      { stdout, patchConsole: false },
    );
    return { ...result, output: () => output };
  }

  const tick = () => new Promise((r) => setTimeout(r, 30));

  it("lists matching skills and completes the pick with Enter instead of sending", async () => {
    const onSubmit = vi.fn();
    const { output } = renderWithSkills(onSubmit);
    for (const char of "make it nicer $ui") enterText(char);
    await vi.waitFor(() => expect(stripAnsi(output())).toContain("$ui-design"));
    expect(stripAnsi(output())).toContain("Design a UI");

    pressEnter();
    expect(onSubmit).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(stripAnsi(output())).toContain("make it nicer $ui-design"));
    await tick();

    pressEnter();
    expect(onSubmit).toHaveBeenCalledWith("make it nicer $ui-design", [], undefined);
  });

  it("closes on Esc and leaves a price alone", async () => {
    const onSubmit = vi.fn();
    const { output } = renderWithSkills(onSubmit);
    for (const char of "$du") enterText(char);
    await vi.waitFor(() => expect(stripAnsi(output())).toContain("Durable workflows"));
    inputHandlers.at(-1)?.("", { escape: true });
    await tick();
    pressEnter();
    expect(onSubmit).toHaveBeenCalledWith("$du", [], undefined);

    const priced = renderWithSkills();
    for (const char of "costs $5") enterText(char);
    await new Promise((r) => setTimeout(r, 20));
    expect(stripAnsi(priced.output())).not.toContain("Durable workflows");
  });
});
