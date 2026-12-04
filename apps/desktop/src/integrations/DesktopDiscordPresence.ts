import {
  DEFAULT_DISCORD_PRESENCE_SETTINGS,
  DiscordPresenceSnapshot,
  type DiscordPresenceSettings,
  type DiscordPresenceStatus,
} from "@t3tools/contracts";
import { DiscordPresenceController } from "@t3tools/discord-presence/controller";
import type * as Electron from "electron";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import { DISCORD_PRESENCE_STATUS_CHANNEL } from "../ipc/channels.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";

export class DesktopDiscordPresence extends Context.Service<
  DesktopDiscordPresence,
  {
    readonly update: (snapshot: unknown) => Effect.Effect<DiscordPresenceStatus>;
    readonly configure: (settings: DiscordPresenceSettings) => Effect.Effect<void>;
    readonly status: Effect.Effect<DiscordPresenceStatus>;
    readonly shutdown: Effect.Effect<void>;
  }
>()("@t3tools/desktop/integrations/DesktopDiscordPresence") {}

const make = Effect.gen(function* () {
  const clock = yield* Clock.Clock;
  const window = yield* ElectronWindow.ElectronWindow;
  const clientSettings = yield* DesktopClientSettings.DesktopClientSettings;
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const testSocket = yield* Config.String("T3CODE_DISCORD_TEST_SOCKET").pipe(Config.option);
  const controller = new DiscordPresenceController({
    now: () => clock.currentTimeMillisUnsafe(),
    ...(!environment.isPackaged && environment.isDevelopment && Option.isSome(testSocket)
      ? { paths: [testSocket.value] }
      : {}),
  });
  let settings = DEFAULT_DISCORD_PRESENCE_SETTINGS;
  let snapshot: DiscordPresenceSnapshot | null = null;
  let idleSince = clock.currentTimeMillisUnsafe();
  let contents: Electron.WebContents | null = null;
  let removeListeners = () => {};
  const decodeSnapshot = Schema.decodeUnknownOption(DiscordPresenceSnapshot);
  const clear = () => {
    snapshot = null;
    controller.update(null, settings);
  };
  const bindRenderer = Effect.gen(function* () {
    const main = yield* window.main;
    if (Option.isNone(main) || main.value.webContents === contents) return;
    removeListeners();
    const current = main.value.webContents;
    contents = current;
    const navigating = (
      _event: Electron.Event,
      _url: string,
      isInPlace: boolean,
      isMainFrame: boolean,
    ) => {
      if (isMainFrame && !isInPlace) clear();
    };
    current.on("render-process-gone", clear);
    current.on("destroyed", clear);
    current.on("did-start-navigation", navigating);
    const unsubscribe = controller.subscribe((status) => {
      if (!current.isDestroyed()) current.send(DISCORD_PRESENCE_STATUS_CHANNEL, status);
    });
    removeListeners = () => {
      current.removeListener("render-process-gone", clear);
      current.removeListener("destroyed", clear);
      current.removeListener("did-start-navigation", navigating);
      unsubscribe();
      contents = null;
    };
  });
  const shutdown = Effect.promise(async () => {
    removeListeners();
    await controller.dispose();
  });
  yield* Effect.addFinalizer(() => shutdown);
  return DesktopDiscordPresence.of({
    status: Effect.sync(() => controller.getStatus()),
    configure: Effect.fn("DesktopDiscordPresence.configure")((next) =>
      Effect.sync(() => {
        settings = next;
        if (!next.enabled || next.hidden) {
          snapshot = null;
          removeListeners();
        }
        controller.update(snapshot, settings);
      }),
    ),
    update: Effect.fn("desktop.discordPresence.update")(function* (raw) {
      const saved = yield* clientSettings.get.pipe(Effect.orElseSucceed(() => Option.none()));
      settings = Option.isSome(saved)
        ? saved.value.discordPresence
        : DEFAULT_DISCORD_PRESENCE_SETTINGS;
      const decoded = decodeSnapshot(raw);
      if (Option.isNone(decoded)) {
        clear();
        return { state: "error", hint: "renderer-unavailable", activity: null };
      }
      const now = clock.currentTimeMillisUnsafe();
      const wasBusy =
        snapshot?.threads.some(
          (thread) => thread.running && !settings.hiddenProjectKeys.includes(thread.projectKey),
        ) === true;
      if (
        wasBusy ||
        decoded.value.threads.some(
          (thread) => thread.running && !settings.hiddenProjectKeys.includes(thread.projectKey),
        )
      ) {
        idleSince = now;
      }
      snapshot = { ...decoded.value, now, idleSince };
      if (settings.enabled && !settings.hidden) yield* bindRenderer;
      controller.update(snapshot, settings);
      return controller.getStatus();
    }),
    shutdown,
  });
});

export const layer = Layer.effect(DesktopDiscordPresence, make);
