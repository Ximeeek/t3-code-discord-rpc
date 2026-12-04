// @effect-diagnostics nodeBuiltinImport:off - The renderer lifecycle fixture uses Node's event emitter.
import * as NodeEvents from "node:events";
import { it } from "@effect/vitest";
import { DEFAULT_CLIENT_SETTINGS, type DiscordPresenceSettings } from "@t3tools/contracts";
import type * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { expect, vi } from "vite-plus/test";

import {
  fakeDiscord,
  presenceSettings,
  presenceSnapshot,
  presenceThread,
} from "@t3tools/discord-presence/testing";
import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import * as Presence from "./DesktopDiscordPresence.ts";

vi.mock("electron", () => ({}));

function withPresence<A>(
  settings: () => DiscordPresenceSettings,
  use: (
    service: Presence.DesktopDiscordPresence["Service"],
    renderer: NodeEvents.EventEmitter,
    discord: Awaited<ReturnType<typeof fakeDiscord>>,
  ) => Effect.Effect<A>,
) {
  return Effect.gen(function* () {
    const discord = yield* Effect.acquireDisposable(Effect.promise(() => fakeDiscord()));
    const renderer = Object.assign(new NodeEvents.EventEmitter(), {
      isDestroyed: () => false,
      send: () => {},
    });
    return yield* Effect.gen(function* () {
      const service = yield* Presence.DesktopDiscordPresence;
      return yield* use(service, renderer, discord);
    }).pipe(
      Effect.provide(Presence.layer),
      Effect.provideService(DesktopClientSettings.DesktopClientSettings, {
        get: Effect.sync(() =>
          Option.some({ ...DEFAULT_CLIENT_SETTINGS, discordPresence: settings() }),
        ),
        set: () => Effect.void,
      }),
      Effect.provideService(ElectronWindow.ElectronWindow, {
        main: Effect.succeedSome({ webContents: renderer } as unknown as Electron.BrowserWindow),
      } as ElectronWindow.ElectronWindow["Service"]),
      Effect.provideService(DesktopEnvironment.DesktopEnvironment, {
        isDevelopment: true,
        isPackaged: false,
      } as DesktopEnvironment.DesktopEnvironment["Service"]),
      Effect.provide(DesktopConfig.layerTest({ T3CODE_DISCORD_TEST_SOCKET: discord.path })),
    );
  }).pipe(Effect.scoped);
}

it.effect("uses saved privacy policy and main time across the untrusted renderer boundary", () => {
  let settings = presenceSettings({ enabled: false });
  return withPresence(
    () => settings,
    (service, _renderer, discord) =>
      Effect.gen(function* () {
        const snapshot = {
          ...presenceSnapshot([presenceThread({ title: "Private sprint" })]),
          now: 0,
          idleSince: 0,
          settings: presenceSettings({ showTitle: true }),
        };
        expect(yield* service.update(snapshot)).toEqual({ state: "hidden", activity: null });
        expect(discord.frames.pending).toBe(0);
        settings = presenceSettings();
        yield* service.configure(settings);
        expect(yield* Effect.promise(() => discord.frames.next())).toMatchObject({ opcode: 0 });
        const frame = yield* Effect.promise(() => discord.frames.next());
        expect(frame).toMatchObject({ body: { args: { activity: { details: "Thinking" } } } });
        expect(JSON.stringify(frame)).not.toContain("Private sprint");
        settings = { ...settings, hiddenProjectKeys: ["environment-1/project-1"] };
        yield* service.configure(settings);
        expect(yield* Effect.promise(() => discord.frames.next())).toMatchObject({
          body: { args: { activity: null } },
        });
      }),
  );
});

it.effect("clears a previously published activity when a renderer sends an invalid snapshot", () =>
  withPresence(
    () => presenceSettings(),
    (service, _renderer, discord) =>
      Effect.gen(function* () {
        yield* service.update(presenceSnapshot());
        yield* Effect.promise(() => discord.frames.next());
        yield* Effect.promise(() => discord.frames.next());
        expect(yield* service.update({ threads: "untrusted" })).toEqual({
          state: "error",
          hint: "renderer-unavailable",
          activity: null,
        });
        expect(yield* Effect.promise(() => discord.frames.next())).toMatchObject({
          body: { args: { activity: null } },
        });
      }),
  ),
);

it.effect.each(["render-process-gone", "destroyed", "did-start-navigation"])(
  "clears presence on renderer %s",
  (event) =>
    withPresence(
      () => presenceSettings(),
      (service, renderer, discord) =>
        Effect.gen(function* () {
          yield* service.update(presenceSnapshot());
          yield* Effect.promise(() => discord.frames.next());
          yield* Effect.promise(() => discord.frames.next());
          renderer.emit(event, {}, "https://untrusted.invalid", false, true);
          expect(yield* Effect.promise(() => discord.frames.next())).toMatchObject({
            body: { args: { activity: null } },
          });
          expect(yield* service.status).toEqual({ state: "hidden", activity: null });
        }),
    ),
);
