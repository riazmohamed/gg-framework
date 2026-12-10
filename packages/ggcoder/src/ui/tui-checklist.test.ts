import { describe, expect, it, vi } from "vitest";
import type {
  ChecklistSnapshot,
  ChecklistSnapshotRow,
} from "@abukhaled/gg-engine/internal/core/checklist-snapshot.js";
import { checklistRunPrompt } from "@abukhaled/gg-engine/internal/core/checklist-prompt.js";
import { CHECKLIST_ITEMS } from "@abukhaled/gg-engine/internal/core/checklist-items.js";
import { createChecklistCommand } from "./tui-checklist.js";

const ctx = {} as never;

function row(index: number, patch: Partial<ChecklistSnapshotRow> = {}): ChecklistSnapshotRow {
  const item = CHECKLIST_ITEMS[index];
  return {
    id: item.id,
    group: item.group,
    title: item.title,
    description: item.description,
    check: item.check,
    skill: null,
    setupCommand: null,
    status: "not-run",
    checkedAt: null,
    commit: null,
    uncommittedChanges: false,
    result: null,
    summary: null,
    findings: [],
    accepted: [],
    evidence: [],
    detection: null,
    runPrompt: checklistRunPrompt(item),
    changedSinceCheck: false,
    ...patch,
  } as ChecklistSnapshotRow;
}

function checklist(items: ChecklistSnapshotRow[]) {
  const snapshot: ChecklistSnapshot = {
    staleAfterDays: 30,
    detectionWarnings: [],
    knowledgeOff: false,
    items,
  };
  const sendPrompt = vi.fn(async () => null);
  const command = createChecklistCommand({
    cwd: () => "/repo",
    sendPrompt,
    read: async () => ({ ok: true, value: snapshot }),
  });
  return { command, sendPrompt };
}

describe("/checklist", () => {
  const passed = row(0, {
    status: "passed",
    checkedAt: "2026-10-01T10:00:00Z",
    summary: "CLAUDE.md is current",
  });

  it("lists items by group with their status", async () => {
    const text = await checklist([passed, row(1)]).command.execute("", ctx);
    expect(text).toContain(`✓ ${CHECKLIST_ITEMS[0].id}`);
    expect(text).toContain("passed, 2026-10-01");
    expect(text).toContain("CLAUDE.md is current");
    expect(text).toContain(`· ${CHECKLIST_ITEMS[1].id}`);
    expect(text).toContain(CHECKLIST_ITEMS[0].group);
  });

  it("runs an item, or the next unchecked one, with the terminal's tool note", async () => {
    const { command, sendPrompt } = checklist([passed, row(1)]);
    await command.execute("next", ctx);
    const [display, prompt] = sendPrompt.mock.calls[0] as unknown as [string, string];
    expect(display).toBe(`/checklist run ${CHECKLIST_ITEMS[1].id}`);
    expect(prompt).toContain("The `checklist` tool is already loaded.");
    expect(prompt).not.toContain("tool_search");
    await command.execute(`run ${CHECKLIST_ITEMS[0].id}`, ctx);
    expect(sendPrompt).toHaveBeenCalledTimes(2);
  });

  it("reports unknown ids, a finished list and bad usage", async () => {
    expect(await checklist([passed]).command.execute("next", ctx)).toBe(
      "Every checklist item is up to date.",
    );
    expect(await checklist([passed]).command.execute("run nope", ctx)).toContain(
      "Unknown checklist item: nope",
    );
    expect(await checklist([passed]).command.execute("run", ctx)).toContain("Usage");
  });
});
