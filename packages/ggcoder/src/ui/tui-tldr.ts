import type { Message } from "@abukhaled/gg-ai";
import { buildEnvDeltaMessage } from "@abukhaled/gg-engine/internal/core/env-delta.js";
import type { SlashCommand } from "@abukhaled/gg-engine/internal/core/slash-commands.js";
import { TLDR_RULES } from "@abukhaled/gg-engine/internal/system-prompt.js";

/**
 * The desktop's TLDR mode (Tools popover) for the terminal. Like the desktop
 * (`AgentSession.setTldr`), the switch is told to the model as a hidden
 * env-delta note carrying `TLDR_RULES`, so turning it on or off never rewrites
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
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role !== "user" || message.provenance?.kind !== "notification") continue;
    if (typeof message.content !== "string") continue;
    if (message.content.includes(TLDR_RULES)) return true;
    if (message.content.includes("TLDR mode is off")) return false;
  }
  return false;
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
