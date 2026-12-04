import { useGT } from "gt-react";
import { EyeIcon, EyeOffIcon } from "lucide-react";

import { isElectron } from "../env";
import { getClientSettings, updateClientSettings, useClientSettings } from "../hooks/useSettings";
import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "./CommandPalette.logic";

export function useCommandPaletteDiscordItem(): CommandPaletteActionItem | null {
  const gt = useGT();
  const settings = useClientSettings((current) => current.discordPresence);
  if (!isElectron || !settings.enabled) return null;
  return {
    kind: "action",
    value: "action:discord-visibility",
    title: settings.hidden ? gt`Show Discord activity again` : gt`Hide Discord activity now`,
    description: gt`Control what appears on your Discord profile`,
    searchTerms: ["discord", "rich presence", "privacy", "hide now", "show again", "pause"],
    icon: settings.hidden ? (
      <EyeIcon className={ITEM_ICON_CLASS} />
    ) : (
      <EyeOffIcon className={ITEM_ICON_CLASS} />
    ),
    run: async () => {
      const current = getClientSettings().discordPresence;
      await updateClientSettings({ discordPresence: { ...current, hidden: !current.hidden } });
    },
  };
}
