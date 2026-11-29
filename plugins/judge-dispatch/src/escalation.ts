import type { EscalationReason, TaskDifficulty } from "#src/routing.ts";

/** The first output line a child writes to ask its parent for a stronger re-dispatch. */
export const ESCALATE_LINE = "ESCALATE: deep-high";

/** How the next dispatch under a remembered name is raised. */
export interface Escalation {
  reason: EscalationReason;
  difficulty: TaskDifficulty;
}

const MEMO_LIMIT = 256;

function remember<V>(entries: Map<string, V>, key: string, value: V): void {
  entries.delete(key);
  entries.set(key, value);
  for (const oldest of entries.keys()) {
    if (entries.size <= MEMO_LIMIT) break;
    entries.delete(oldest);
  }
}

export function firstOutputLine(output: string): string | undefined {
  for (const line of output.split("\n")) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

/**
 * The child output inside the host's `<task-result>` envelope, which is the
 * delivery text of a background task job: everything after its `<output>` or
 * `<preview …>` line. Empty when the envelope has neither.
 */
export function taskResultOutput(envelope: string): string {
  const lines = envelope.split("\n");
  const start = lines.findIndex((line) => line.trim() === "<output>" || line.trim().startsWith("<preview "));
  return start < 0 ? "" : lines.slice(start + 1).join("\n");
}

/**
 * Per-session memory of routed children whose next dispatch must be raised. A
 * record is keyed by the caller's task name or, for an unnamed task, the
 * host-allocated child ID. The key is exact, so `Lane-1` and `Lane-2` stay
 * apart. `ESCALATE: deep-high` raises the retry to `demanding`. Failure after
 * judge-dispatch applies a routine route raises it to `standard`. Each record
 * serves one later dispatch.
 */
export class EscalationMemo {
  #raised = new Map<string, Escalation>();

  settle(name: string, failed: boolean, output: string, lowered = false): void {
    if (firstOutputLine(output) === ESCALATE_LINE) {
      remember(this.#raised, name, { reason: "escalate", difficulty: "demanding" });
    } else if (failed && lowered) {
      remember(this.#raised, name, { reason: "failure", difficulty: "standard" });
    }
  }

  /** The escalation remembered for a task name, left in place until a routed dispatch uses it. */
  peek(name: string): Escalation | undefined {
    return this.#raised.get(name);
  }

  /** Drop the record once a dispatch under its name has been routed with it. */
  consume(name: string): void {
    this.#raised.delete(name);
  }
}
