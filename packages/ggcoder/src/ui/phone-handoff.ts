import { execFile } from "node:child_process";

/** What `pew2 handoff --json` answers: whether it worked, in words to show. */
export interface PhoneHandoffResult {
  ok: boolean;
  message: string;
}

export interface PhoneHandoffRequest {
  sessionId: string;
  cwd: string;
  /** This process, while a reply still runs in it: the phone shows that live first. */
  pid?: number;
}

export const PEW2_MISSING =
  "pew2 is not installed on this computer, so there is no phone to hand this chat to.";
export const PEW2_SILENT = "pew2 did not answer. Check it is running: pew2 doctor";
export const HANDOFF_NOT_SAVED = "This chat is not saved, so it can't be handed to your phone.";

/** How long the terminal waits after a handed-over reply ends before leaving:
 *  longer than the pause before a queued message starts its own run. */
export const PHONE_EXIT_DELAY_MS = 500;

export function handoffArgs(request: PhoneHandoffRequest): string[] {
  return [
    "handoff",
    "--session",
    request.sessionId,
    "--cwd",
    request.cwd,
    ...(request.pid ? ["--pid", String(request.pid)] : []),
    "--json",
  ];
}

/** One `pew2 handoff` run, as it left the process. */
export interface Pew2Run {
  stdout: string;
  /** Node's spawn error, e.g. "ENOENT" when pew2 is not on PATH. */
  code?: string;
}

export function readHandoffAnswer(run: Pew2Run): PhoneHandoffResult {
  if (run.code === "ENOENT") return { ok: false, message: PEW2_MISSING };
  // pew2 exits 1 on a refusal and still prints why: the answer is the output.
  const line = run.stdout.trim().split("\n").at(-1) ?? "";
  try {
    const parsed: unknown = JSON.parse(line);
    if (parsed && typeof parsed === "object") {
      const { ok, message } = parsed as { ok?: unknown; message?: unknown };
      if (typeof message === "string" && message.trim()) {
        return { ok: ok === true, message: message.trim() };
      }
    }
  } catch {
    // Not an answer: said below.
  }
  return { ok: false, message: PEW2_SILENT };
}

export type Pew2Runner = (args: string[]) => Promise<Pew2Run>;

const runPew2: Pew2Runner = (args) =>
  new Promise((resolve) => {
    execFile("pew2", args, { timeout: 30_000, windowsHide: true }, (error, stdout) => {
      const code: unknown = (error as { code?: unknown } | null)?.code;
      resolve({
        stdout: typeof stdout === "string" ? stdout : "",
        ...(typeof code === "string" ? { code } : {}),
      });
    });
  });

/** Ask pew2 to send this chat to the phone. Never rejects. */
export async function handoffToPhone(
  request: PhoneHandoffRequest,
  run: Pew2Runner = runPew2,
): Promise<PhoneHandoffResult> {
  try {
    return readHandoffAnswer(await run(handoffArgs(request)));
  } catch {
    return { ok: false, message: PEW2_SILENT };
  }
}

/** What the exit summary says after a handoff, in place of the resume hint. */
export function phoneExitFooter(sessionId: string | undefined): string {
  return sessionId
    ? `Handed to your phone. To take it back here: ogcoder --resume ${sessionId}`
    : "Handed to your phone.";
}
