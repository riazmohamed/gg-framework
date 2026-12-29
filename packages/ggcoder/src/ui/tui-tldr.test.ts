import type { Message } from "@abukhaled/gg-ai";
import { describe, expect, it } from "vitest";
import {
  createTldrCommand,
  isTldrOn,
  keepTldrThroughCompaction,
  noteTldrChange,
  parseTldrArg,
  repeatTldrNote,
} from "./tui-tldr.js";

function textOf(message: Message | undefined): string {
  return typeof message?.content === "string" ? message.content : "";
}

describe("parseTldrArg", () => {
  it("flips on no argument and reads on/off", () => {
    expect(parseTldrArg("", false)).toBe(true);
    expect(parseTldrArg("  ", true)).toBe(false);
    expect(parseTldrArg("ON", false)).toBe(true);
    expect(parseTldrArg("off", true)).toBe(false);
    expect(parseTldrArg("maybe", false)).toBeNull();
  });
});

describe("noteTldrChange", () => {
  it("appends one hidden note per change and nothing when unchanged", () => {
    const messages: Message[] = [];
    expect(noteTldrChange(messages, false, false)).toBe(false);
    expect(noteTldrChange(messages, false, true)).toBe(true);
    expect(textOf(messages[0])).toContain("TLDR mode is on");
    expect(messages[0]?.provenance?.visibility).toBe("hidden");
    expect(noteTldrChange(messages, true, false)).toBe(true);
    expect(textOf(messages[1])).toContain("TLDR mode is off");
  });
});

describe("/tldr", () => {
  it("toggles the session and tells the model", async () => {
    const messages: Message[] = [{ role: "system", content: "prompt" }];
    const cmd = createTldrCommand({ messages: () => messages });
    const ctx = {} as never;
    expect(await cmd.execute("", ctx)).toContain("TLDR mode on");
    expect(isTldrOn(messages)).toBe(true);
    expect(messages).toHaveLength(2);
    messages.push({ role: "assistant", content: [{ type: "text", text: "ok" }] } as Message);
    expect(await cmd.execute("on", ctx)).toBe("TLDR mode is already on.");
    expect(messages).toHaveLength(3);
    expect(await cmd.execute("off", ctx)).toContain("TLDR mode off");
    expect(isTldrOn(messages)).toBe(false);
    expect(messages).toHaveLength(4);
    expect(await cmd.execute("loud", ctx)).toBe("Usage: /tldr [on|off]");
  });
});

describe("repeatTldrNote", () => {
  it("repeats the rules before a prompt only while on, and not straight after the switch", () => {
    const messages: Message[] = [{ role: "system", content: "prompt" }];
    repeatTldrNote(messages);
    expect(messages).toHaveLength(1);
    noteTldrChange(messages, false, true);
    repeatTldrNote(messages);
    expect(messages).toHaveLength(2);
    messages.push({ role: "user", content: "hi" }, { role: "assistant", content: "ok" });
    repeatTldrNote(messages);
    expect(messages).toHaveLength(5);
    expect(textOf(messages.at(-1))).toContain("TLDR mode is on");
    noteTldrChange(messages, true, false);
    repeatTldrNote(messages);
    expect(messages).toHaveLength(6);
  });
});

describe("keepTldrThroughCompaction", () => {
  const compacted: Message[] = [
    { role: "system", content: "prompt" },
    { role: "user", content: "summary" },
    { role: "assistant", content: "kept 1" },
    { role: "user", content: "kept 2" },
  ];

  it("puts a summarized-away note back ahead of the retained messages", () => {
    const before: Message[] = [];
    noteTldrChange(before, false, true);
    const after = keepTldrThroughCompaction(before, compacted, 2);
    expect(isTldrOn(after)).toBe(true);
    expect(after.slice(-2)).toEqual(compacted.slice(-2));
    expect(after).toHaveLength(5);
    expect(keepTldrThroughCompaction(before, after, 2)).toBe(after);
  });

  it("leaves the history alone when TLDR is off", () => {
    expect(keepTldrThroughCompaction([], compacted, 2)).toBe(compacted);
  });
});
