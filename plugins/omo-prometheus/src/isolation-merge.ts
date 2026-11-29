import type { AgentSession } from "@oh-my-pi/pi-coding-agent";
import type { Setting } from "@oh-my-pi/pi-coding-agent/config/registry";
import { cfgTaskIsolationApply, cfgTaskIsolationMerge } from "@oh-my-pi/pi-coding-agent/task/settings";
import { isRecord } from "@oh-my-pi/pi-utils";

interface RuntimeSetting<T> {
  value?: T;
  pinnedDefault?: boolean;
}

interface IsolationOverrides {
  merge: RuntimeSetting<"patch" | "branch">;
  apply: RuntimeSetting<boolean>;
  announced?: boolean;
}

function captureRuntime<T>(settings: AgentSession["settings"], setting: Setting<T>, overrides: unknown): RuntimeSetting<T> {
  for (const segment of setting.segments) {
    if (!isRecord(overrides)) return {};
    overrides = overrides[segment];
  }
  if (overrides == null) return {};
  return settings.hasRuntimeOverride(setting) ? { value: setting.get(settings) } : { pinnedDefault: true };
}

function captureIsolation(settings: AgentSession["settings"]): IsolationOverrides {
  const overrides =
    settings.getProvenance(cfgTaskIsolationMerge) === "runtime" || settings.getProvenance(cfgTaskIsolationApply) === "runtime"
      ? settings.overlayLayers().overrides
      : undefined;
  return {
    merge: captureRuntime(settings, cfgTaskIsolationMerge, overrides),
    apply: captureRuntime(settings, cfgTaskIsolationApply, overrides),
  };
}

function restoreRuntime<T>(settings: AgentSession["settings"], setting: Setting<T>, previous: RuntimeSetting<T>): void {
  if (previous.value !== undefined) setting.override(settings, previous.value);
  else {
    setting.clearOverride(settings);
    if (previous.pinnedDefault) setting.pinDefault(settings);
  }
}

/**
 * Host patch merges apply each isolated child's delta to the parent checkout uncommitted, dropping the child's
 * commits, and capture-only runs keep the changes in artifacts. Atlas applies changes through branch merges so
 * per-slice commits land. Restoration returns each changed setting to its previous layer.
 */
const forcedMerges = new WeakMap<AgentSession, IsolationOverrides>();

/** Pins the isolation settings before dispatch. Returns true for the first change to their effective values. */
export function forceBranchMerge(session: AgentSession): boolean {
  const { settings } = session;
  const saved = forcedMerges.get(session);
  const previous = saved ?? captureIsolation(settings);
  if (!saved) forcedMerges.set(session, previous);
  const changeMerge = cfgTaskIsolationMerge.get(settings) === "patch";
  const changeApply = !cfgTaskIsolationApply.get(settings);
  if (!saved || changeMerge || !settings.hasRuntimeOverride(cfgTaskIsolationMerge)) cfgTaskIsolationMerge.override(settings, "branch");
  if (!saved || changeApply || !settings.hasRuntimeOverride(cfgTaskIsolationApply)) cfgTaskIsolationApply.override(settings, true);
  if (previous.announced || (!changeMerge && !changeApply)) return false;
  previous.announced = true;
  return true;
}

export function restoreIsolationMerge(session: AgentSession): void {
  const previous = forcedMerges.get(session);
  if (!previous) return;
  forcedMerges.delete(session);
  const { settings } = session;
  restoreRuntime(settings, cfgTaskIsolationMerge, previous.merge);
  restoreRuntime(settings, cfgTaskIsolationApply, previous.apply);
}
