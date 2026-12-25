import { describeError } from "@/lib/errors";
import { logAudit } from "@/lib/audit";
import { runDeviceAction } from "./index";
import { actionText, dropExpected, expectChange, recordAction } from "./history";
import { controlled } from "./hub";
import { PLAY_FOUND } from "./media";
import type { Integration } from "./store";

export type ControlValue = boolean | string | number | undefined;

// One control on one device, by whoever asked (a user's email, "Flow: Night", "Dashboard: Hall"): run on the device,
// then written to its history and the audit log. Throws the device's error in plain words.
export async function controlDevice(i: Integration, c: { deviceId: string; deviceName: string; key: string; label: string; value?: ControlValue; valueLabel?: string }, by: string, ip?: string) {
  expectChange(i.id, c.deviceId, c.key, c.value);
  try {
    await runDeviceAction(i, c.deviceId, c.key, c.value);
  } catch (err) {
    dropExpected(i.id, c.deviceId, c.key);
    const message = describeError(err);
    console.error(`[integration:${i.config.provider}] ${i.name} ${c.deviceId} ${c.key}: ${message}`);
    throw new Error(message);
  }
  controlled(i.id, c.deviceId, c.key, c.value);
  const what = c.key === PLAY_FOUND ? `Played ${c.valueLabel || "from the search"}` : actionText(c.label, c.value, c.valueLabel);
  await recordAction(i.id, c.deviceId, c.key, what, c.value, by, c.valueLabel);
  await logAudit({ userEmail: by, action: "control", resource: "device", detail: `${i.name} · ${c.deviceName}: ${what}`, ip });
}
