import { describe, expect, it } from "vitest";
import { paidSwitchHint, unconfirmedPaidSwitch } from "./paid-model-switch.js";

const FAST = "anthropic:claude-fable-5-2-fast";

describe("unconfirmedPaidSwitch", () => {
  it("refuses a paid model without the user's yes", () => {
    const error = unconfirmedPaidSwitch(FAST, "claude-fable-5-2", false);
    expect(error?.name).toBe("PaidModelConfirmationError");
    expect(error?.message).toContain("spends real money");
    expect(paidSwitchHint(error!, FAST)).toContain(`/model ${FAST} --confirm-paid`);
  });

  it("lets a confirmed paid switch, a standard model, or the current model through", () => {
    expect(unconfirmedPaidSwitch(FAST, "claude-fable-5-2", true)).toBeNull();
    expect(unconfirmedPaidSwitch("anthropic:claude-fable-5-2", "x", false)).toBeNull();
    expect(unconfirmedPaidSwitch(FAST, "claude-fable-5-2-fast", false)).toBeNull();
  });
});
