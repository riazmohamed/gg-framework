import chalk from "chalk";
import type { Theme } from "../theme/theme.js";
import { diagramRuns, KIND, layoutMermaid } from "./mermaid-ascii.js";

/**
 * A finished ```mermaid fence drawn as box art, the desktop app's way (gg-app's
 * MermaidBlock, same layout module). Returns null when the fence should stay a
 * code block: a diagram kind this doesn't draw, or one wider than the terminal.
 * A diagram that can't be read keeps its source with the reason under it.
 */
export function renderMermaidToAnsi(
  content: readonly string[],
  width: number,
  theme: Theme,
): { lines: string[] } | { lines: null; note?: string } {
  const layout = layoutMermaid(content.join("\n"));
  if (!layout) return { lines: null };
  if (!layout.ok) return { lines: null, note: `Mermaid diagram not drawn: ${layout.error}` };
  const d = layout.diagram;
  if (d.cols > width) {
    return { lines: null, note: "Mermaid diagram too wide for this terminal; showing its source." };
  }
  const ink: Record<number, string> = {
    [KIND.wire]: theme.textDim,
    [KIND.arrow]: theme.accent,
    [KIND.box]: theme.primary,
    [KIND.text]: theme.text,
    [KIND.label]: theme.textMuted,
  };
  const lines = diagramRuns(d).map((runs) =>
    runs
      .map((run) => {
        const color = ink[run.kind];
        return color ? chalk.hex(color)(run.text) : run.text;
      })
      .join("")
      .trimEnd(),
  );
  for (const loop of d.loops) lines.push(chalk.hex(theme.textMuted)(`↺ ${loop}`));
  return { lines };
}
