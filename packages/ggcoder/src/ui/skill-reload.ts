import type { AgentTool } from "@abukhaled/gg-agent";
import type {
  BlockedSkill,
  Skill,
  SkillDiscovery,
} from "@abukhaled/gg-engine/internal/core/skills.js";
import { createSkillTool } from "@abukhaled/gg-engine/internal/tools/skill.js";
import { log } from "@abukhaled/gg-core";

/**
 * Skills added or removed since ogcoder started reach the next new chat, as in
 * the desktop app (AgentSession.refreshSkills runs on each new chat). Never
 * mid-conversation: the skill catalog sits in the cached system prompt.
 *
 * `skills`, `blocked` and `tools` are the start-up arrays the prompt builder,
 * the `$` picker and UI remounts all read, so they are refilled in place.
 */
export function createSkillReloader(opts: {
  skills: Skill[];
  blocked: BlockedSkill[];
  tools: AgentTool[];
  discover: () => Promise<SkillDiscovery>;
}): () => Promise<AgentTool | null> {
  const fingerprint = (skills: readonly Skill[], blocked: readonly BlockedSkill[]): string =>
    JSON.stringify([skills, blocked]);
  return async () => {
    let found: SkillDiscovery;
    try {
      found = await opts.discover();
    } catch (err) {
      // A failed reread keeps the skills this session already had.
      log("WARN", "skills", "Skill reload failed", {
        message: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
    if (fingerprint(found.skills, found.blocked) === fingerprint(opts.skills, opts.blocked)) {
      return null;
    }
    opts.skills.splice(0, opts.skills.length, ...found.skills);
    opts.blocked.splice(0, opts.blocked.length, ...found.blocked);
    const tool = createSkillTool(opts.skills, undefined, opts.blocked);
    const at = opts.tools.findIndex((t) => t.name === "skill");
    if (at >= 0) opts.tools[at] = tool;
    else if (opts.skills.length > 0) opts.tools.push(tool);
    else return null;
    log("INFO", "skills", `Skills reloaded for the new chat (${opts.skills.length})`);
    return tool;
  };
}
