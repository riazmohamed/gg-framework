import { describe, expect, it } from "vitest";
import {
  SKILL_HEADING,
  applySkillMentions,
  completeSkill,
  filterSkills,
  skillToken,
} from "./skill-mentions.js";

describe("skillToken", () => {
  it("finds the $word at the cursor", () => {
    expect(skillToken("use $ui-de", 10)).toEqual({ query: "ui-de", from: 4, to: 10 });
    expect(skillToken("$", 1)).toEqual({ query: "", from: 0, to: 1 });
    expect(skillToken("x ($dur", 7)?.query).toBe("dur");
  });

  it("ignores prices, mid-word dollars and code fences", () => {
    expect(skillToken("costs $5", 8)).toBeNull();
    expect(skillToken("a$b", 3)).toBeNull();
    expect(skillToken("```\n$x", 6)).toBeNull();
    expect(skillToken("plain text", 5)).toBeNull();
  });
});

describe("filterSkills", () => {
  const skills = [
    { name: "durable", description: "d" },
    { name: "ui-design", description: "u" },
    { name: "lean", description: "l", hidden: true },
    { name: "re-ui", description: "r" },
  ];
  it("lists prefix matches first and never hidden skills", () => {
    expect(filterSkills(skills, "ui").map((s) => s.name)).toEqual(["ui-design", "re-ui"]);
    expect(filterSkills(skills, "").map((s) => s.name)).toEqual(["durable", "ui-design", "re-ui"]);
  });
});

describe("completeSkill", () => {
  it("replaces the word and leaves the cursor after a space", () => {
    const text = "please $ui and go";
    const token = skillToken(text, 10)!;
    expect(completeSkill(text, token, "ui-design")).toEqual({
      text: "please $ui-design and go",
      cursor: 18,
    });
    const end = skillToken("$du", 3)!;
    expect(completeSkill("$du", end, "durable")).toEqual({ text: "$durable ", cursor: 9 });
  });
});

describe("applySkillMentions", () => {
  const names = ["ui-design", "durable"];
  it("moves known skills into the desktop's block", () => {
    expect(applySkillMentions("make the page nicer $UI-design please", names)).toBe(
      `make the page nicer please\n\n${SKILL_HEADING}\n- ui-design`,
    );
    expect(applySkillMentions("$durable", names)).toBe(`${SKILL_HEADING}\n- durable`);
  });

  it("leaves prices, unknown names, fences and repeats alone", () => {
    expect(applySkillMentions("costs $5 and $nope", names)).toBe("costs $5 and $nope");
    expect(applySkillMentions("```\n$durable\n```", names)).toBe("```\n$durable\n```");
    expect(applySkillMentions("$durable then $durable", names)).toBe(
      `then\n\n${SKILL_HEADING}\n- durable`,
    );
  });
});
