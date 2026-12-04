import { DiscordPresenceStatus } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as Presence from "../../integrations/DesktopDiscordPresence.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

export const updateDiscordPresence = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.DISCORD_PRESENCE_UPDATE_CHANNEL,
  payload: Schema.Unknown,
  result: DiscordPresenceStatus,
  handler: (snapshot) =>
    Presence.DesktopDiscordPresence.pipe(Effect.flatMap((presence) => presence.update(snapshot))),
});

export const getDiscordPresenceStatus = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.DISCORD_PRESENCE_GET_STATUS_CHANNEL,
  payload: Schema.Void,
  result: DiscordPresenceStatus,
  handler: () =>
    Presence.DesktopDiscordPresence.pipe(Effect.flatMap((presence) => presence.status)),
});
