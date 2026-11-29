import type { AgentSession } from "@oh-my-pi/pi-coding-agent";
import { cfgTaskIsolationApply, cfgTaskIsolationMerge } from "@oh-my-pi/pi-coding-agent/task/settings";

/**
 * Host patch merges apply each isolated child's delta to the parent checkout uncommitted, dropping the child's
 * commits, and capture-only runs keep the changes in artifacts. Atlas applies changes through branch merges so
 * per-slice commits land. Restoration returns each changed setting to its previous layer.
 */
const forcedMerges = new WeakMap<AgentSession, { mergeWasRuntime?: boolean; applyWasRuntime?: boolean }>();

/** Forces branch merges to apply isolated changes for this session; returns whether any setting changed now. */
export function forceBranchMerge(session: AgentSession): boolean {
  const { settings } = session;
  if (forcedMerges.has(session)) return false;
  const replaceMerge = cfgTaskIsolationMerge.get(settings) === "patch";
  const replaceApply = !cfgTaskIsolationApply.get(settings);
  if (!replaceMerge && !replaceApply) return false;
  forcedMerges.set(session, {
    mergeWasRuntime: replaceMerge ? settings.getProvenance(cfgTaskIsolationMerge) === "runtime" : undefined,
    applyWasRuntime: replaceApply ? settings.getProvenance(cfgTaskIsolationApply) === "runtime" : undefined,
  });
  if (replaceMerge) cfgTaskIsolationMerge.override(settings, "branch");
  if (replaceApply) cfgTaskIsolationApply.override(settings, true);
  return true;
}

export function restoreIsolationMerge(session: AgentSession): void {
  const previous = forcedMerges.get(session);
  if (!previous) return;
  forcedMerges.delete(session);
  const { settings } = session;
  if (previous.mergeWasRuntime === true) cfgTaskIsolationMerge.override(settings, "patch");
  else if (previous.mergeWasRuntime === false) cfgTaskIsolationMerge.clearOverride(settings);
  if (previous.applyWasRuntime === true) cfgTaskIsolationApply.override(settings, false);
  else if (previous.applyWasRuntime === false) cfgTaskIsolationApply.clearOverride(settings);
}
