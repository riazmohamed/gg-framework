import { describe, expect, it } from "vitest";
import type { AgentTool } from "@abukhaled/gg-agent";
import type { Skill } from "@abukhaled/gg-engine/internal/core/skills.js";
import { createSkillReloader } from "./skill-reload.js";

const skill = (name: string): Skill => ({
  name,
  description: `${name} skill`,
  content: "body",
  source: "global",
});

describe("createSkillReloader", () => {
  it("refills the shared arrays in place and swaps the skill tool", async () => {
    const skills = [skill("old")];
    const tools = [{ name: "read" }, { name: "skill" }] as unknown as AgentTool[];
    let found = [skill("old"), skill("new")];
    const reload = createSkillReloader({
      skills,
      blocked: [],
      tools,
      discover: async () => ({ skills: found, blocked: [] }),
    });

    const tool = await reload();
    expect(skills.map((s) => s.name)).toEqual(["old", "new"]);
    expect(tool?.name).toBe("skill");
    expect(tools[1]).toBe(tool);
    expect(tool?.description).toContain("new");

    // Unchanged on disk: nothing to rebuild.
    expect(await reload()).toBeNull();

    found = [];
    expect((await reload())?.name).toBe("skill");
    expect(skills).toEqual([]);
  });

  it("adds the tool when the session started with no skills, and survives a failed read", async () => {
    const skills: Skill[] = [];
    const tools = [{ name: "read" }] as unknown as AgentTool[];
    let fail = true;
    const reload = createSkillReloader({
      skills,
      blocked: [],
      tools,
      discover: async () => {
        if (fail) throw new Error("disk");
        return { skills: [skill("first")], blocked: [] };
      },
    });
    expect(await reload()).toBeNull();
    fail = false;
    await reload();
    expect(tools.map((t) => t.name)).toEqual(["read", "skill"]);
  });
});
