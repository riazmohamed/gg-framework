import { useEffect, useState } from "react";
import { getPhoneControl, setPhoneControl } from "./agent";
import { toast } from "./toast";
import { useSettingsPageReady } from "./settings-ready";
import { Switch } from "./settings-ui";

/**
 * Settings switch for phone control (pew2), the same Switch as Keep awake. Off by
 * default. Saved by the sidecar, which writes or removes the discovery file at once.
 */
export function PhoneControlButton(): React.ReactElement {
  // null until the sidecar answers; the setting defaults to off.
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(false);
  // The switch is disabled (and assumes Off) until the sidecar answers.
  useSettingsPageReady(read);

  useEffect(() => {
    let cancelled = false;
    void getPhoneControl()
      .then((enabled) => {
        if (!cancelled) setOn(enabled);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRead(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle(): Promise<void> {
    if (on === null || busy) return;
    setBusy(true);
    try {
      setOn(await setPhoneControl(!on));
    } catch (e) {
      toast(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Switch
      label="Phone control"
      checked={on ?? false}
      disabled={on === null || busy}
      onChange={() => void toggle()}
    />
  );
}
