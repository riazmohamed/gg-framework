import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// mermaid-ascii.ts is a byte-for-byte copy of gg-app/src/mermaid-ascii.ts (pure,
// DOM-free) so the terminal draws the same diagrams as the desktop app. gg-app
// keeps the original untouched, so upstream merges land there cleanly. When this
// fails after a sync, copy it over: cp gg-app/src/mermaid-ascii.ts packages/ggcoder/src/ui/utils/
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const desktop = here("../../../../../gg-app/src/mermaid-ascii.ts");

describe("mermaid-ascii copy", () => {
  it.runIf(existsSync(desktop))("matches the desktop app's module", () => {
    expect(readFileSync(here("./mermaid-ascii.ts"), "utf8")).toBe(readFileSync(desktop, "utf8"));
  });
});
