import {
  DEFAULT_DISCORD_PRESENCE_SETTINGS,
  type DiscordPresenceSettings,
  type DiscordPresenceSnapshot,
  type DiscordPresenceThread,
} from "@t3tools/contracts";

export const NOW = 1_795_000_000_000;
export const APPLICATION_ID = "123456789012345678";

export function presenceSettings(
  patch: Partial<DiscordPresenceSettings> = {},
): DiscordPresenceSettings {
  return {
    ...DEFAULT_DISCORD_PRESENCE_SETTINGS,
    enabled: true,
    applicationId: APPLICATION_ID,
    ...patch,
  };
}

export function presenceThread(patch: Partial<DiscordPresenceThread> = {}): DiscordPresenceThread {
  return {
    id: "thread-1",
    projectKey: "environment-1/project-1",
    phase: "thinking",
    running: true,
    updatedAt: NOW,
    startedAt: NOW - 45_000,
    provider: "codex",
    model: "gpt-6.1-sol",
    effort: "high",
    subagents: 0,
    ...patch,
  };
}

export function presenceSnapshot(threads = [presenceThread()]): DiscordPresenceSnapshot {
  return { now: NOW, idleSince: NOW, threads };
}
