import { createFileRoute } from "@tanstack/react-router";

import { DiscordSettings } from "../components/settings/DiscordSettings";

export const Route = createFileRoute("/_chat/settings/discord")({
  component: DiscordSettings,
});
