import { describe, expect, it } from "vitest";
import stripAnsi from "strip-ansi";
import { renderMarkdownToAnsiLines } from "./markdown-renderer.js";
import type { Theme } from "../theme/theme.js";
import darkTheme from "../theme/dark.json" with { type: "json" };

const theme = darkTheme as Theme;

const COMPLETE_TABLE =
  "Intro line.\n\n| Name | Status |\n|---|---|\n| alpha | ok |\n| beta | failed |";

function renderPlain(text: string, options?: { isPending?: boolean; height?: number }): string[] {
  return renderMarkdownToAnsiLines({
    text,
    theme,
    width: 80,
    isPending: options?.isPending ?? false,
    availableTerminalHeight: options?.height,
  }).map((line) => stripAnsi(line));
}

describe("renderMarkdownToAnsiLines tables", () => {
  it("renders a complete table as a box-drawing table", () => {
    const lines = renderPlain(COMPLETE_TABLE);
    expect(lines.some((line) => line.startsWith("┌"))).toBe(true);
    expect(lines.some((line) => line.includes("alpha"))).toBe(true);
    expect(lines.some((line) => line.includes("|"))).toBe(false);
  });

  it("keeps a streaming table intact when the last row is partial", () => {
    const partial = COMPLETE_TABLE + "\n| gamma | in prog";
    const lines = renderPlain(partial, { isPending: true });
    // The completed rows still render as a table…
    expect(lines.some((line) => line.startsWith("┌"))).toBe(true);
    expect(lines.some((line) => line.includes("beta"))).toBe(true);
    // …and the half-streamed row is held back instead of dumped as raw pipes.
    expect(lines.some((line) => line.includes("| gamma"))).toBe(false);
  });

  it("holds back a streaming table header whose separator has not arrived", () => {
    const headerOnly = "Intro line.\n\n| Name | Status |";
    const lines = renderPlain(headerOnly, { isPending: true });
    expect(lines.some((line) => line.includes("| Name"))).toBe(false);
  });

  it("holds back a streaming header plus partial separator", () => {
    const partialSeparator = "Intro line.\n\n| Name | Status |\n|---|-";
    const lines = renderPlain(partialSeparator, { isPending: true });
    expect(lines.some((line) => line.includes("|"))).toBe(false);
  });

  it("still renders raw pipe lines verbatim when finalized (history parity)", () => {
    const headerOnly = "Intro line.\n\n| Name | Status |";
    const lines = renderPlain(headerOnly);
    expect(lines.some((line) => line.includes("| Name | Status |"))).toBe(true);
  });

  it("clamps a tall pending table to the available terminal height", () => {
    const manyRows = Array.from({ length: 30 }, (_, i) => `| row${i} | value${i} |`).join("\n");
    const tall = `| Name | Status |\n|---|---|\n${manyRows}`;
    const height = 10;
    const lines = renderPlain(tall, { isPending: true, height });
    expect(lines.length).toBeLessThanOrEqual(height);
    expect(lines.at(-1)).toContain("... generating more ...");
  });

  it("does not clamp tall tables when finalized", () => {
    const manyRows = Array.from({ length: 30 }, (_, i) => `| row${i} | value${i} |`).join("\n");
    const tall = `| Name | Status |\n|---|---|\n${manyRows}`;
    const lines = renderPlain(tall, { height: 10 });
    expect(lines.length).toBeGreaterThan(30);
    expect(lines.some((line) => line.includes("generating more"))).toBe(false);
  });
});

describe("renderMarkdownToAnsiLines mermaid", () => {
  const FLOW = "```mermaid\nflowchart TD\n  A[Start] --> B[Build]\n  B --> C[Ship]\n```";

  it("draws a finished flowchart as box art instead of source", () => {
    const lines = renderPlain(FLOW);
    const text = lines.join("\n");
    expect(text).toContain("Start");
    expect(text).toContain("Ship");
    expect(text).not.toContain("flowchart TD");
    expect(text).toMatch(/[┌╭]/);
  });

  it("keeps a fence that is still streaming as source", () => {
    const lines = renderPlain(FLOW.slice(0, -3), { isPending: true });
    expect(lines.join("\n")).toContain("flowchart TD");
  });

  it("leaves kinds it doesn't draw as a code block", () => {
    const lines = renderPlain('```mermaid\npie title Pets\n  "Dogs" : 3\n```');
    expect(lines.join("\n")).toContain("pie title Pets");
  });

  it("shows the source with a note when the diagram is wider than the terminal", () => {
    const LR =
      "```mermaid\nflowchart LR\n  A[Collect the inputs] --> B[Validate every field] --> C[Save the record]\n```";
    const wide = renderMarkdownToAnsiLines({ text: LR, theme, width: 10 }).map((l) => stripAnsi(l));
    expect(wide[0]).toContain("flow");
    expect(wide.join("\n")).toContain("too wide");
  });
});
