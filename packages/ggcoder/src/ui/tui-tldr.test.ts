import type { Message } from "@abukhaled/gg-ai";
import { describe, expect, it } from "vitest";
import { createTldrCommand, isTldrOn, noteTldrChange, parseTldrArg } from "./tui-tldr.js";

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
