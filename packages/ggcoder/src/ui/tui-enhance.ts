import type { Message, Provider, ThinkingLevel } from "@abukhaled/gg-ai";
import type { AuthStorage } from "@abukhaled/gg-core";
import {
  claudeCodeComplete,
  resolveClaudeCodeProcess,
} from "@abukhaled/gg-engine/internal/core/claude-code/complete.js";
import { detectProjectStack } from "@abukhaled/gg-engine/internal/core/language-detector.js";
import { getAuthStorageKeys } from "@abukhaled/gg-core";
import type { SlashCommand } from "@abukhaled/gg-engine/internal/core/slash-commands.js";
import {
  enhancePrompt,
  type EnhanceResult,
} from "@abukhaled/gg-engine/internal/utils/prompt-enhancer.js";

export interface EnhanceRoute {
  provider: Provider;
  model: string;
  thinking?: ThinkingLevel;
  maxTokens: number;
  baseUrl?: string;
  cwd: string;
  authStorage?: AuthStorage;
}

export interface EnhanceDeps {
  route: () => EnhanceRoute;
  /** Put the rewrite in the input box, for the user to edit or send. */
  putInComposer: (text: string) => void;
  enhance?: typeof enhancePrompt;
}

/** The corrected terms, as the desktop shows them under the rewrite. */
export function describeEnhancement(result: EnhanceResult): string {
  const terms = result.segments.flatMap((segment) =>
    segment.kind === "term" && segment.original !== segment.text
      ? [`  ${segment.original} → ${segment.text}${segment.note ? ` (${segment.note})` : ""}`]
      : [],
  );
  // The composer collapses a multi-line injection to a paste placeholder, so
  // the rewrite is shown here in full as well.
  const lines = [
    "Rewritten prompt (now in the input box; press Enter to send it):",
    "",
    ...result.enhanced.split("\n").map((line) => `  ${line}`),
  ];
  if (terms.length > 0) lines.push("", "Terms:", ...terms);
  return lines.join("\n");
}

/** `/enhance <draft>`: rewrite a draft prompt faithfully, then hand it back. */
export function createEnhanceCommand(deps: EnhanceDeps): SlashCommand {
  return {
    name: "enhance",
    aliases: [],
    description: "Rewrite a draft prompt into a clearer request",
    usage: "/enhance <draft prompt>",
    async execute(args) {
      const draft = args.trim();
      if (!draft) return "Usage: /enhance <draft prompt>";
      const route = deps.route();
      if (!route.authStorage) return "The prompt enhancer needs a logged-in session.";
      let stack = "";
      try {
        stack = detectProjectStack(route.cwd);
      } catch {
        // Best-effort: no stack hint.
      }
      try {
        // A Claude subscription runs through the official Claude Code, same as
        // AgentSession.enhancePrompt; every other route uses stored credentials.
        const claudeCode = await resolveClaudeCodeProcess(
          route.authStorage,
          route.provider,
          route.cwd,
        );
        const creds: { accessToken: string; accountId?: string; baseUrl?: string } = claudeCode
          ? { accessToken: "" }
          : await route.authStorage.resolveCredentials(route.provider, {
              storageKeys: getAuthStorageKeys(route.provider, route.model),
            });
        const result = await (deps.enhance ?? enhancePrompt)({
          provider: route.provider,
          model: route.model,
          thinking: route.thinking,
          maxTokens: route.maxTokens,
          prompt: draft,
          stack,
          apiKey: creds.accessToken,
          baseUrl: route.baseUrl ?? creds.baseUrl,
          accountId: creds.accountId,
          ...(claudeCode
            ? {
                complete: (messages: Message[]) =>
                  claudeCodeComplete({
                    ...claudeCode,
                    model: route.model,
                    messages,
                    thinking: route.thinking,
                  }),
              }
            : {}),
        });
        deps.putInComposer(result.enhanced);
        return describeEnhancement(result);
      } catch (error) {
        return `Could not enhance the prompt: ${error instanceof Error ? error.message : String(error)}`;
      }
    },
  };
}
