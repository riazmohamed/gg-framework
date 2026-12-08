import {
  readChecklistSnapshot,
  type ChecklistSnapshot,
} from "@abukhaled/gg-engine/internal/core/checklist-snapshot.js";
import type { ChecklistStatus } from "@abukhaled/gg-engine/internal/core/checklist-store.js";
import type { SlashCommand } from "@abukhaled/gg-engine/internal/core/slash-commands.js";

/**
 * Show a prompt in the transcript as `display` and send `prompt` to the agent.
 * Resolves to a message to show instead when it can't run now (a turn is busy).
 */
export type SendPrompt = (display: string, prompt: string) => Promise<string | null>;

const STATUS_MARK: Record<ChecklistStatus, string> = {
  passed: "✓",
  "needs-work": "✗",
  due: "↻",
  "not-run": "·",
  "not-applicable": "–",
};

const STATUS_WORD: Record<ChecklistStatus, string> = {
  passed: "passed",
  "needs-work": "needs work",
  due: "due again",
  "not-run": "not checked",
  "not-applicable": "not applicable",
};

/**
 * The checklist run prompt assumes the desktop's deferred tools (`tool_search`
 * first). The terminal app loads every tool up front, so that step is replaced;
 * if upstream rewords it, the replace is a no-op and the model copes.
 */
function forTerminal(prompt: string): string {
  return prompt.replace(
    'The `checklist` tool is loaded on demand. Call `tool_search` with the query "checklist" first.',
    "The `checklist` tool is already loaded.",
  );
}

export function formatChecklist(snapshot: ChecklistSnapshot): string {
  const lines = ["Project checklist"];
  let group = "";
  for (const row of snapshot.items) {
    if (row.group !== group) {
      group = row.group;
      lines.push("", group);
    }
    const when = row.checkedAt ? `, ${row.checkedAt.slice(0, 10)}` : "";
    const changed = row.changedSinceCheck && row.checkedAt ? ", code changed since" : "";
    lines.push(
      `  ${STATUS_MARK[row.status]} ${row.id.padEnd(22)} ${row.title} (${STATUS_WORD[row.status]}${when}${changed})`,
    );
    if (row.summary && row.status !== "not-run") lines.push(`      ${row.summary}`);
  }
  for (const warning of snapshot.detectionWarnings) lines.push(`! ${warning}`);
  lines.push(
    "",
    `Results are stored in .gg-checklist.json and fall due after ${snapshot.staleAfterDays} days.`,
    "Run one with /checklist run <id>, or the next unchecked one with /checklist next.",
  );
  return lines.join("\n");
}

export interface ChecklistDeps {
  cwd: () => string;
  sendPrompt: SendPrompt;
  read?: (cwd: string) => ReturnType<typeof readChecklistSnapshot>;
}

/** `/checklist` lists the items; `run <id>` / `next` has the agent check one. */
export function createChecklistCommand(deps: ChecklistDeps): SlashCommand {
  return {
    name: "checklist",
    aliases: [],
    description: "Project checklist; `run <id>` or `next` checks an item",
    usage: "/checklist [run <id> | next]",
    async execute(args) {
      const [sub, id, ...rest] = args.trim().split(/\s+/).filter(Boolean);
      if (rest.length > 0 || (sub && sub !== "run" && sub !== "next") || (sub === "run" && !id)) {
        return "Usage: /checklist [run <id> | next]";
      }
      const read = deps.read ?? ((cwd) => readChecklistSnapshot(cwd, new Date()));
      const snapshot = await read(deps.cwd());
      if (!snapshot.ok) return `Could not read the checklist: ${snapshot.error}`;
      if (!sub) return formatChecklist(snapshot.value);
      const row =
        sub === "next"
          ? snapshot.value.items.find((item) => item.status === "not-run" || item.status === "due")
          : snapshot.value.items.find((item) => item.id === id);
      if (!row) {
        return sub === "next"
          ? "Every checklist item is up to date."
          : `Unknown checklist item: ${id}. Run /checklist to see the ids.`;
      }
      if (!row.runPrompt) return `No check is defined for ${row.id}.`;
      return (await deps.sendPrompt(`/checklist run ${row.id}`, forTerminal(row.runPrompt))) ?? "";
    },
  };
}
