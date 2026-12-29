import type { Message } from "@abukhaled/gg-ai";
import { buildEnvDeltaMessage, toldByNotes } from "@abukhaled/gg-engine/internal/core/env-delta.js";
import type { SlashCommand } from "@abukhaled/gg-engine/internal/core/slash-commands.js";

/**
 * The desktop's TLDR mode (Tools popover) for the terminal. Like the desktop
 * (`AgentSession.setTldr`), the switch is told to the model as a hidden
 * env-delta note carrying the TLDR rules, so turning it on or off never rewrites
 * the cached system prompt. Whether it is on is read back from the last such
 * note, so it follows the conversation through remounts, `--resume` and `/new`
 * with no state of its own.
 */
export interface TldrCommandDeps {
  /** The conversation the note is appended to. */
  messages: () => Message[];
}

/** On when the conversation's latest TLDR note turned it on. */
export function isTldrOn(messages: readonly Message[]): boolean {
  return toldByNotes(messages).tldr === true;
}

/**
 * Repeat the rules just before a prompt while TLDR is on, like the desktop:
 * replies grow as the note ages. Skipped when the note is already the last message.
 */
export function repeatTldrNote(messages: Message[]): void {
  if (!isTldrOn(messages) || isTldrOn(messages.slice(-1))) return;
  noteTldrChange(messages, false, true);
}

/**
 * Compaction can summarize the note away, which would turn TLDR off unasked.
 * Put it back ahead of the retained messages, so their count still holds.
 */
export function keepTldrThroughCompaction(
  before: readonly Message[],
  after: Message[],
  retainedCount: number,
): Message[] {
  if (!isTldrOn(before) || isTldrOn(after)) return after;
  const note: Message[] = [];
  noteTldrChange(note, false, true);
  const at = Math.max(0, after.length - retainedCount);
  return [...after.slice(0, at), ...note, ...after.slice(at)];
}

/** `on`, `off`, or empty to flip; null for anything else. */
export function parseTldrArg(args: string, current: boolean): boolean | null {
  const arg = args.trim().toLowerCase();
  if (arg === "") return !current;
  if (arg === "on") return true;
  if (arg === "off") return false;
  return null;
}

/** Append the note that tells the model TLDR mode changed. False when nothing changed. */
export function noteTldrChange(messages: Message[], before: boolean, after: boolean): boolean {
  const note = buildEnvDeltaMessage({ tldr: before }, { tldr: after });
  if (!note) return false;
  messages.push(note);
  return true;
}

/** `/tldr [on|off]` — short replies for the rest of this session. */
export function createTldrCommand(deps: TldrCommandDeps): SlashCommand {
  return {
    name: "tldr",
    aliases: [],
    description: "Short replies: the outcome and what you need to know",
    usage: "/tldr [on|off]",
    execute(args) {
      const before = isTldrOn(deps.messages());
      const after = parseTldrArg(args, before);
      if (after === null) return "Usage: /tldr [on|off]";
      if (after === before) return `TLDR mode is already ${after ? "on" : "off"}.`;
      noteTldrChange(deps.messages(), before, after);
      return after
        ? "TLDR mode on: replies lead with the outcome and stay short. /tldr off to undo."
        : "TLDR mode off: replies are back to their normal length.";
    },
  };
}
