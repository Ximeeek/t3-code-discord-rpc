// @effect-diagnostics globalTimers:off - This Node adapter owns and cancels lazy socket scheduling timers.
// @effect-diagnostics globalDate:off - The controller's injectable clock keeps scheduling and protocol timestamps in one domain.
import {
  DEFAULT_DISCORD_PRESENCE_SETTINGS,
  DiscordPresenceSettings,
  DiscordPresenceSnapshot,
  type DiscordPresenceActivity,
  type DiscordPresenceStatus,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { buildDiscordPresence, isDiscordApplicationId } from "./core.ts";
import { connectDiscordIpc, isDiscordIpcError, type DiscordIpcConnection } from "./ipc.ts";

const decodeSettings = Schema.decodeUnknownOption(DiscordPresenceSettings);
const decodeSnapshot = Schema.decodeUnknownOption(DiscordPresenceSnapshot);
const SEND_INTERVAL_MS = 15_000;
const PUBLIC_FIELDS = [
  "showActivity",
  "showModel",
  "showEffort",
  "showElapsed",
  "showSubagents",
  "showTitle",
  "showProject",
  "showBranch",
  "showDiffStats",
  "showSessionStats",
] as const;

export class DiscordPresenceController {
  #settings = DEFAULT_DISCORD_PRESENCE_SETTINGS;
  #snapshot: DiscordPresenceSnapshot | null = null;
  #status: DiscordPresenceStatus = { state: "hidden", activity: null };
  #listeners = new Set<(status: DiscordPresenceStatus) => void>();
  #connection: DiscordIpcConnection | null = null;
  #connectingAbort: AbortController | null = null;
  #work: Promise<void> | null = null;
  #generation = 0;
  #disposed = false;
  #lastSentAt = Number.NEGATIVE_INFINITY;
  #lastSent = "null";
  #retryDelay = 1_000;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #sendTimer: ReturnType<typeof setTimeout> | undefined;
  #idleTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #options: {
    readonly paths?: readonly string[];
    readonly now?: () => number;
    readonly onStatus?: (status: DiscordPresenceStatus) => void;
  };

  constructor(
    options: {
      readonly paths?: readonly string[];
      readonly now?: () => number;
      readonly onStatus?: (status: DiscordPresenceStatus) => void;
    } = {},
  ) {
    this.#options = options;
  }

  #now() {
    return this.#options.now?.() ?? Date.now();
  }

  #activity(): DiscordPresenceActivity | null {
    return this.#snapshot === null
      ? null
      : buildDiscordPresence(
          {
            ...this.#snapshot,
            now: this.#now(),
            idleSince: Math.min(this.#snapshot.idleSince, this.#now()),
          },
          this.#settings,
        );
  }

  #publish(status: DiscordPresenceStatus) {
    if (JSON.stringify(status) === JSON.stringify(this.#status)) return;
    this.#status = status;
    this.#options.onStatus?.(status);
    for (const listener of this.#listeners) listener(status);
  }

  getStatus(): DiscordPresenceStatus {
    return this.#status;
  }

  subscribe(listener: (status: DiscordPresenceStatus) => void) {
    this.#listeners.add(listener);
    listener(this.#status);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  update(snapshot: unknown, settings: unknown): void {
    if (this.#disposed) return;
    const parsedSettings = decodeSettings(settings);
    const next = Option.getOrElse(parsedSettings, () => DEFAULT_DISCORD_PRESENCE_SETTINGS);
    const changedApplication = next.applicationId !== this.#settings.applicationId;
    const lessSharing =
      PUBLIC_FIELDS.some((field) => this.#settings[field] && !next[field]) ||
      next.hiddenProjectKeys.some((key) => !this.#settings.hiddenProjectKeys.includes(key));
    this.#settings = next;
    this.#snapshot = Option.getOrNull(decodeSnapshot(snapshot));
    if (changedApplication || lessSharing) {
      this.#disconnect();
      this.#publish({ state: "hidden", activity: null });
    }
    clearTimeout(this.#idleTimer);
    this.#idleTimer = undefined;
    const activity = this.#activity();
    if (activity === null) {
      this.#disconnect();
      const setup = next.enabled && !next.hidden && !isDiscordApplicationId(next.applicationId);
      this.#publish({ state: setup ? "setup-required" : "hidden", activity: null });
      return;
    }
    if (
      this.#snapshot !== null &&
      !this.#snapshot.threads.some(
        (thread) => thread.running && !next.hiddenProjectKeys.includes(thread.projectKey),
      )
    ) {
      const remaining = Math.max(
        1,
        next.idleTimeoutMinutes * 60_000 - (this.#now() - this.#snapshot.idleSince),
      );
      this.#idleTimer = setTimeout(() => this.update(this.#snapshot, this.#settings), remaining);
      this.#idleTimer.unref();
    }
    this.#schedule();
  }

  #disconnect() {
    this.#generation++;
    this.#connectingAbort?.abort();
    this.#connectingAbort = null;
    clearTimeout(this.#retryTimer);
    clearTimeout(this.#sendTimer);
    this.#retryTimer = undefined;
    this.#sendTimer = undefined;
    const connection = this.#connection;
    this.#connection = null;
    this.#lastSent = "null";
    this.#retryDelay = 1_000;
    if (connection !== null) {
      // Clearing is immediate: privacy controls must not wait behind the publishing throttle.
      void connection
        .setActivity(null)
        .catch(() => {})
        .finally(() => connection.close());
    }
  }

  #schedule() {
    if (this.#disposed || this.#work !== null || this.#retryTimer !== undefined) return;
    const desired = this.#activity();
    if (desired === null || JSON.stringify(desired) === this.#lastSent) return;
    const delay = Math.max(0, SEND_INTERVAL_MS - (this.#now() - this.#lastSentAt));
    if (delay > 0) {
      if (this.#sendTimer === undefined) {
        this.#sendTimer = setTimeout(() => {
          this.#sendTimer = undefined;
          this.#schedule();
        }, delay);
        this.#sendTimer.unref();
      }
      return;
    }
    const work = this.#flush();
    this.#work = work;
    void work.finally(() => {
      if (this.#work === work) this.#work = null;
      this.#schedule();
    });
  }

  async #flush() {
    const generation = this.#generation;
    try {
      if (this.#connection === null) {
        const abort = new AbortController();
        this.#connectingAbort = abort;
        const connection = await connectDiscordIpc({
          applicationId: this.#settings.applicationId,
          ...(this.#options.paths === undefined ? {} : { paths: this.#options.paths }),
          signal: abort.signal,
          onDisconnect: () => {
            if (this.#connection !== connection || this.#disposed) return;
            this.#connection = null;
            this.#lastSent = "null";
            this.#unavailable();
          },
        });
        if (this.#connectingAbort === abort) this.#connectingAbort = null;
        if (generation !== this.#generation || this.#disposed) {
          connection.close();
          return;
        }
        this.#connection = connection;
      }
      const activity = this.#activity();
      if (activity === null || generation !== this.#generation || this.#disposed) return;
      const key = JSON.stringify(activity);
      if (key === this.#lastSent) return;
      this.#lastSentAt = this.#now();
      await this.#connection.setActivity(activity);
      if (generation !== this.#generation || this.#disposed) return;
      this.#connectingAbort = null;
      this.#lastSent = key;
      this.#retryDelay = 1_000;
      this.#publish({ state: "connected", activity });
    } catch (error) {
      if (generation !== this.#generation || this.#disposed) return;
      const connection = this.#connection;
      this.#connection = null;
      connection?.close();
      this.#lastSent = "null";
      if (isDiscordIpcError(error) && error.code === "rejected") {
        this.#publish({ state: "error", hint: "rejected", activity: null });
      } else this.#publish({ state: "not-running", activity: null });
      this.#retry();
    }
  }

  #unavailable() {
    this.#publish({ state: "not-running", activity: null });
    this.#retry();
  }

  #retry() {
    if (this.#disposed || this.#activity() === null || this.#retryTimer !== undefined) return;
    const delay = this.#retryDelay;
    this.#retryDelay = Math.min(60_000, delay * 2);
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = undefined;
      this.#schedule();
    }, delay);
    this.#retryTimer.unref();
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#connectingAbort?.abort();
    this.#connectingAbort = null;
    clearTimeout(this.#idleTimer);
    this.#idleTimer = undefined;
    const connection = this.#connection;
    this.#connection = null;
    this.#generation++;
    clearTimeout(this.#retryTimer);
    clearTimeout(this.#sendTimer);
    this.#retryTimer = undefined;
    this.#sendTimer = undefined;
    if (connection !== null) {
      await connection.setActivity(null).catch(() => {});
      connection.close();
    }
    this.#listeners.clear();
    this.#status = { state: "hidden", activity: null };
  }
}
