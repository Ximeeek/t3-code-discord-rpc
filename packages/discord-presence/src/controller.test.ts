import { describe, expect, it, vi } from "vite-plus/test";
import { DEFAULT_DISCORD_PRESENCE_SETTINGS, type DiscordPresenceStatus } from "@t3tools/contracts";
import { DiscordPresenceController } from "./controller.ts";
import { buildDiscordPresence } from "./core.ts";
import { fakeDiscord } from "./fakeDiscord.test-support.ts";
import {
  NOW,
  presenceSettings,
  presenceSnapshot,
  presenceThread,
} from "./fixtures.test-support.ts";

function statusWhen(controller: DiscordPresenceController, state: DiscordPresenceStatus["state"]) {
  const result = Promise.withResolvers<DiscordPresenceStatus>();
  const unsubscribe = controller.subscribe((status) => {
    if (status.state === state) result.resolve(status);
  });
  return result.promise.finally(unsubscribe);
}

function fakeClock() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(NOW);
  return {
    now: () => vi.getMockedSystemTime()?.getTime() ?? NOW,
    async advance(milliseconds: number) {
      await vi.advanceTimersByTimeAsync(milliseconds);
    },
    [Symbol.dispose]() {
      vi.useRealTimers();
    },
  };
}

describe("Discord presence lifecycle", () => {
  it("does no scheduled work until explicitly enabled and configured", async () => {
    using clock = fakeClock();
    const controller = new DiscordPresenceController({ paths: [], now: clock.now });
    expect(vi.getTimerCount()).toBe(0);
    controller.update(presenceSnapshot(), DEFAULT_DISCORD_PRESENCE_SETTINGS);
    expect(controller.getStatus()).toEqual({ state: "hidden", activity: null });
    expect(vi.getTimerCount()).toBe(0);
    controller.update(presenceSnapshot(), { ...DEFAULT_DISCORD_PRESENCE_SETTINGS, enabled: true });
    expect(controller.getStatus()).toEqual({ state: "setup-required", activity: null });
    expect(vi.getTimerCount()).toBe(0);
    await controller.dispose();
  });

  it("coalesces semantic updates at 15 seconds while preserving the original turn timer", async () => {
    await using discord = await fakeDiscord();
    using clock = fakeClock();
    const controller = new DiscordPresenceController({ paths: [discord.path], now: clock.now });
    try {
      const connected = statusWhen(controller, "connected");
      const snapshot = presenceSnapshot();
      controller.update(snapshot, presenceSettings());
      await connected;
      expect(await discord.frames.next()).toMatchObject({ opcode: 0 });
      const first = await discord.frames.next();
      expect(first).toMatchObject({
        body: { args: { activity: buildDiscordPresence(snapshot, presenceSettings()) } },
      });
      controller.update({ ...snapshot, now: NOW + 1_000 }, presenceSettings());
      expect(vi.getTimerCount()).toBe(0);
      controller.update(
        presenceSnapshot([presenceThread({ phase: "planning" })]),
        presenceSettings(),
      );
      controller.update(
        presenceSnapshot([presenceThread({ phase: "editing" })]),
        presenceSettings(),
      );
      expect(discord.frames.pending).toBe(0);
      await clock.advance(14_999);
      expect(discord.frames.pending).toBe(0);
      await clock.advance(1);
      const final = await discord.frames.next();
      expect(final).toMatchObject({
        body: {
          args: {
            activity: { details: "Editing code", timestamps: { start: (NOW - 45_000) / 1_000 } },
          },
        },
      });
    } finally {
      await controller.dispose();
    }
  });

  it("clears immediately on hide, disables pending retries, and clears again on quit", async () => {
    await using discord = await fakeDiscord();
    using clock = fakeClock();
    const controller = new DiscordPresenceController({ paths: [discord.path], now: clock.now });
    const connected = statusWhen(controller, "connected");
    controller.update(presenceSnapshot(), presenceSettings());
    await connected;
    await discord.frames.next();
    await discord.frames.next();
    controller.update(presenceSnapshot([presenceThread({ phase: "editing" })]), presenceSettings());
    controller.update(presenceSnapshot(), presenceSettings({ hidden: true }));
    expect(controller.getStatus()).toEqual({ state: "hidden", activity: null });
    expect(await discord.frames.next()).toMatchObject({ body: { args: { activity: null } } });
    await discord.disconnects.next();
    expect(vi.getTimerCount()).toBe(0);
    const reconnected = statusWhen(controller, "connected");
    controller.update(presenceSnapshot(), presenceSettings());
    await clock.advance(15_000);
    await reconnected;
    await discord.frames.next();
    await discord.frames.next();
    const disposing = controller.dispose();
    expect(await discord.frames.next()).toMatchObject({ body: { args: { activity: null } } });
    await disposing;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reconnects to a restarted fake Discord and republishes only the latest safe snapshot", async () => {
    await using discord = await fakeDiscord();
    using clock = fakeClock();
    const controller = new DiscordPresenceController({ paths: [discord.path], now: clock.now });
    try {
      const connected = statusWhen(controller, "connected");
      controller.update(presenceSnapshot(), presenceSettings());
      await connected;
      await discord.frames.next();
      await discord.frames.next();
      const unavailable = statusWhen(controller, "not-running");
      await discord.stop();
      await unavailable;
      controller.update(
        presenceSnapshot([
          presenceThread({ phase: "browsing", title: "sk-proj-private", model: "custom/private" }),
        ]),
        presenceSettings(),
      );
      await discord.restart();
      const reconnected = statusWhen(controller, "connected");
      await clock.advance(15_000);
      await reconnected;
      expect(await discord.frames.next()).toMatchObject({ opcode: 0 });
      const set = await discord.frames.next();
      expect(set).toMatchObject({
        body: {
          args: { activity: { details: "Browsing the web", state: "Codex · Custom model · high" } },
        },
      });
      expect(JSON.stringify(set)).not.toContain("sk-proj-private");
    } finally {
      await controller.dispose();
    }
  });

  it("expires idle presence without another renderer event and never reconnects while disabled", async () => {
    await using discord = await fakeDiscord();
    using clock = fakeClock();
    const controller = new DiscordPresenceController({ paths: [discord.path], now: clock.now });
    try {
      const connected = statusWhen(controller, "connected");
      controller.update(
        presenceSnapshot([presenceThread({ running: false, phase: "idle" })]),
        presenceSettings({ idleTimeoutMinutes: 1 }),
      );
      await connected;
      await discord.frames.next();
      await discord.frames.next();
      await clock.advance(60_000);
      expect(await discord.frames.next()).toMatchObject({ body: { args: { activity: null } } });
      await discord.disconnects.next();
      expect(controller.getStatus().state).toBe("hidden");
      controller.update(presenceSnapshot(), presenceSettings({ enabled: false }));
      await clock.advance(600_000);
      expect(discord.frames.pending).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      await controller.dispose();
    }
  });

  it("cancels a pending handshake on disable and never sends the stale desired activity", async () => {
    await using discord = await fakeDiscord({ manualReady: true });
    using clock = fakeClock();
    const controller = new DiscordPresenceController({ paths: [discord.path], now: clock.now });
    controller.update(presenceSnapshot(), presenceSettings());
    await discord.frames.next();
    controller.update(presenceSnapshot(), presenceSettings({ enabled: false }));
    expect(vi.getTimerCount()).toBe(0);
    await discord.disconnects.next();
    expect(discord.frames.pending).toBe(0);
    expect(controller.getStatus().state).toBe("hidden");
    await controller.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["field", "project"])(
    "clears immediately on a %s opt-out with other work still running",
    async (kind) => {
      await using discord = await fakeDiscord();
      using clock = fakeClock();
      const controller = new DiscordPresenceController({ paths: [discord.path], now: clock.now });
      try {
        const settings = presenceSettings({ showTitle: true });
        const snapshot = presenceSnapshot([
          presenceThread({ title: "Private sprint", updatedAt: NOW + 1 }),
          presenceThread({ id: "other", projectKey: "other/project", title: "Public work" }),
        ]);
        const connected = statusWhen(controller, "connected");
        controller.update(snapshot, settings);
        await connected;
        await discord.frames.next();
        await discord.frames.next();
        const next =
          kind === "field"
            ? { ...settings, showTitle: false }
            : { ...settings, hiddenProjectKeys: ["environment-1/project-1"] };
        controller.update(snapshot, next);
        expect(await discord.frames.next()).toMatchObject({ body: { args: { activity: null } } });
        expect(controller.getStatus()).toEqual({ state: "hidden", activity: null });
        const republished = statusWhen(controller, "connected");
        await clock.advance(15_000);
        await republished;
        expect(await discord.frames.next()).toMatchObject({ opcode: 0 });
        const frame = await discord.frames.next();
        expect(frame).toMatchObject({
          body: { args: { activity: buildDiscordPresence(snapshot, next) } },
        });
        expect(JSON.stringify(frame)).not.toContain("Private sprint");
      } finally {
        await controller.dispose();
      }
    },
  );
});
