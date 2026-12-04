import { useAtomValue } from "@effect/atom-react";
import { useEffect } from "react";

import { useClientSettings, useClientSettingsHydrated } from "../../hooks/useSettings";
import { discordPresenceSnapshotAtom } from "../../state/discordPresence";

function PublishDiscordPresence() {
  const snapshot = useAtomValue(discordPresenceSnapshotAtom);
  const bridge = window.desktopBridge?.discordPresence;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs the reduced client snapshot with the desktop's local Discord IPC owner
  useEffect(() => {
    if (bridge !== undefined) void bridge.update(snapshot).catch(() => undefined);
  }, [bridge, snapshot]);
  return null;
}

export function DesktopDiscordPresenceCoordinator() {
  const hydrated = useClientSettingsHydrated();
  const settings = useClientSettings((value) => value.discordPresence);
  return hydrated &&
    settings.enabled &&
    !settings.hidden &&
    window.desktopBridge?.discordPresence ? (
    <PublishDiscordPresence />
  ) : null;
}
