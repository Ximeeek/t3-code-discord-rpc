import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_DISCORD_PRESENCE_SETTINGS,
  type DiscordPresenceSettings,
  type DiscordPresenceStatus,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import { isDiscordApplicationId } from "@t3tools/discord-presence/core";
import { ArrowUpRightIcon, EyeIcon, EyeOffIcon, ShieldCheckIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "../../env";
import {
  getClientSettings,
  updateClientSettings,
  useClientSettings,
} from "../../hooks/useSettings";
import {
  discordPresenceProjectsAtom,
  discordPresenceSnapshotAtom,
  discordPresenceStatusAtom,
} from "../../state/discordPresence";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { DiscordPresencePreview } from "./DiscordPresencePreview";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const SETUP_GUIDE =
  "https://github.com/Ximeeek/t3-code-discord-rpc/blob/main/docs/user/discord-rich-presence.md";

const SAFE_FIELDS = [
  {
    key: "showActivity",
    label: msg("Agent activity"),
    description: msg("Show what the agent is doing, based on activity kinds only."),
  },
  {
    key: "showModel",
    label: msg("Provider and model"),
    description: msg("Show recognized providers and known models. Custom names stay private."),
  },
  {
    key: "showEffort",
    label: msg("Reasoning effort"),
    description: msg("Show a recognized effort level, such as high."),
  },
  {
    key: "showElapsed",
    label: msg("Elapsed time"),
    description: msg("Start the timer at the beginning of the selected turn."),
  },
  {
    key: "showSubagents",
    label: msg("Subagent count"),
    description: msg("Show the number of active subagents."),
  },
] as const;

const EXTRA_FIELDS = [
  {
    key: "showTitle",
    label: msg("Thread title"),
    description: msg("Show the chat name when it passes privacy filtering."),
  },
  {
    key: "showProject",
    label: msg("Project name"),
    description: msg("Show the project name when it passes privacy filtering."),
  },
  {
    key: "showBranch",
    label: msg("Git branch"),
    description: msg("Show the branch name when it passes privacy filtering."),
  },
  {
    key: "showDiffStats",
    label: msg("Diff statistics"),
    description: msg("Show file counts and added or removed lines, when already available."),
  },
  {
    key: "showSessionStats",
    label: msg("Session statistics"),
    description: msg("Show the turn count, when already available."),
  },
] as const;

const STATUS_LABELS = {
  connected: msg("Connected"),
  "not-running": msg("Discord not running"),
  "setup-required": msg("Setup required"),
  hidden: msg("Hidden"),
  error: msg("Error"),
} as const;

const STATUS_HINTS = {
  "invalid-application": msg("Enter the application ID from the Discord Developer Portal."),
  "connection-failed": msg(
    "Open the Discord desktop app on this machine. Reconnection is automatic.",
  ),
  rejected: msg("Discord rejected the activity. Check the application ID and uploaded asset keys."),
  "renderer-unavailable": msg(
    "Activity was hidden because the app could not confirm its current state.",
  ),
} as const;

function updateDiscordSettings(patch: Partial<DiscordPresenceSettings>): Promise<void> {
  return updateClientSettings({
    discordPresence: { ...getClientSettings().discordPresence, ...patch },
  });
}

function DiscordStatus({
  status,
  settings,
}: {
  status: DiscordPresenceStatus;
  settings: DiscordPresenceSettings;
}) {
  const m = useMessages();
  const state = !settings.enabled || settings.hidden ? "hidden" : status.state;
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <Badge
        variant={state === "connected" ? "success" : state === "error" ? "error" : "secondary"}
      >
        {m(STATUS_LABELS[state])}
      </Badge>
    </span>
  );
}

function DiscordSettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const settings = useClientSettings((current) => current.discordPresence);
  const status = useAtomValue(discordPresenceStatusAtom);
  const statusHint =
    status.hint ??
    (status.state === "setup-required"
      ? "invalid-application"
      : status.state === "not-running"
        ? "connection-failed"
        : undefined);
  const snapshot = useAtomValue(discordPresenceSnapshotAtom);
  const projects = useAtomValue(discordPresenceProjectsAtom);
  const [applicationIdDraft, setApplicationIdDraft] = useState<string | null>(null);
  const [idleTimeoutDraft, setIdleTimeoutDraft] = useState<string | null>(null);
  const idleTimeout = idleTimeoutDraft ?? String(settings.idleTimeoutMinutes);
  const idleTimeoutValue = Number(idleTimeout);
  const idleTimeoutValid =
    Number.isInteger(idleTimeoutValue) && idleTimeoutValue >= 1 && idleTimeoutValue <= 120;
  const saveIdleTimeout = () => {
    if (idleTimeoutValid) void updateDiscordSettings({ idleTimeoutMinutes: idleTimeoutValue });
    setIdleTimeoutDraft(null);
  };
  const applicationId = applicationIdDraft ?? settings.applicationId;
  const applicationIdValid = isDiscordApplicationId(applicationId);
  const saveApplicationId = () => {
    if (applicationId === "" || applicationIdValid) {
      void updateDiscordSettings({ applicationId });
      setApplicationIdDraft(null);
    }
  };
  const unknownHiddenKeys = settings.hiddenProjectKeys.filter(
    (key) => !projects.some((project) => project.key === key),
  );
  const fields = (entries: typeof SAFE_FIELDS | typeof EXTRA_FIELDS) =>
    entries.map((field) => (
      <SettingsRow
        key={field.key}
        title={m(field.label)}
        description={m(field.description)}
        control={
          <Switch
            aria-label={m(field.label)}
            checked={settings[field.key]}
            onCheckedChange={(checked) => void updateDiscordSettings({ [field.key]: checked })}
          />
        }
      />
    ));
  return (
    <SettingsPageContainer>
      <SettingsSection
        title={gt`Discord`}
        headerAction={<DiscordStatus status={status} settings={settings} />}
      >
        <SettingsRow
          {...setting("discord-presence")}
          title={gt`Share activity on Discord`}
          description={gt`Show agent activity on your Discord profile from this desktop app. Off until you turn it on.`}
          control={
            <Switch
              aria-label={gt`Share activity on Discord`}
              checked={settings.enabled}
              onCheckedChange={(enabled) => void updateDiscordSettings({ enabled })}
            />
          }
        />
        <SettingsRow
          {...setting("discord-application")}
          title={gt`Application ID`}
          description={
            <T>
              Create your own Discord application, then copy its public application ID. No token or
              sign-in is needed.
            </T>
          }
          status={
            applicationId && !applicationIdValid ? (
              <span role="alert" className="text-destructive-foreground">
                <T>Enter an application ID with 17 to 20 digits.</T>
              </span>
            ) : undefined
          }
          control={
            <div className="flex w-full flex-col gap-2 sm:w-64">
              <Input
                aria-label={gt`Discord application ID`}
                aria-invalid={applicationId.length > 0 && !applicationIdValid}
                autoComplete="off"
                inputMode="numeric"
                maxLength={20}
                font="mono"
                placeholder="123456789012345678"
                value={applicationId}
                onChange={(event) => setApplicationIdDraft(event.target.value.trim())}
                onBlur={saveApplicationId}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    saveApplicationId();
                  }
                }}
              />
              <a
                href={SETUP_GUIDE}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 self-end rounded-sm text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <T>Discord setup guide</T>
                <ArrowUpRightIcon aria-hidden className="size-3" />
              </a>
            </div>
          }
        />
        {settings.enabled && !settings.hidden && statusHint ? (
          <p className="px-4 py-3 text-xs text-muted-foreground">{m(STATUS_HINTS[statusHint])}</p>
        ) : null}
        <SettingsRow
          {...setting("discord-hide")}
          title={gt`Take a break from sharing`}
          description={gt`Hide immediately, then show again whenever you are ready. These actions are also in the command palette.`}
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={!settings.enabled}
              onClick={() => void updateDiscordSettings({ hidden: !settings.hidden })}
            >
              {settings.hidden ? <EyeIcon aria-hidden /> : <EyeOffIcon aria-hidden />}
              {settings.hidden ? gt`Show again` : gt`Hide now`}
            </Button>
          }
        />
      </SettingsSection>
      <SettingsSection title={gt`Preview`}>
        <DiscordPresencePreview
          settings={settings}
          snapshot={snapshot}
          sentActivity={status.activity}
          connected={status.state === "connected"}
        />
      </SettingsSection>
      <SettingsSection {...setting("discord-fields")} title={gt`Activity details`}>
        {fields(SAFE_FIELDS)}
      </SettingsSection>
      <SettingsSection {...setting("discord-extras")} title={gt`Optional details`}>
        <div className="flex items-start gap-2 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          <ShieldCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>
            <T>
              Anything shown is visible on your Discord profile. These details are off by default.
              Sensitive-looking titles, project names and branches are dropped entirely.
            </T>
          </p>
        </div>
        {fields(EXTRA_FIELDS)}
      </SettingsSection>
      <SettingsSection title={gt`Privacy controls`}>
        <SettingsRow
          {...setting("discord-idle")}
          title={gt`Clear after idle`}
          description={gt`Clear activity after this many minutes with no running turn. Quitting, disabling or hiding also clears it.`}
          control={
            <div className="w-24">
              <Input
                aria-label={gt`Idle timeout in minutes`}
                type="number"
                min={1}
                max={120}
                value={idleTimeout}
                aria-invalid={!idleTimeoutValid}
                onChange={(event) => setIdleTimeoutDraft(event.target.value)}
                onBlur={saveIdleTimeout}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    saveIdleTimeout();
                  }
                }}
              />
            </div>
          }
        />
        <SettingsRow
          {...setting("discord-projects")}
          title={gt`Never show these projects`}
          description={gt`Hidden projects never contribute activity, names, statistics or thread counts, even when an optional detail is enabled.`}
        >
          <div className="space-y-3 py-3">
            {projects.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                <T>Connected projects appear here.</T>
              </p>
            ) : (
              projects.map((project) => (
                <label
                  key={project.key}
                  className="flex items-center justify-between gap-4 rounded-md px-1 py-1 text-sm"
                >
                  <span className="min-w-0 break-words">{project.name}</span>
                  <Switch
                    aria-label={gt`Never show ${{ project: project.name }}`}
                    checked={settings.hiddenProjectKeys.includes(project.key)}
                    onCheckedChange={(checked) => {
                      const current = getClientSettings().discordPresence.hiddenProjectKeys;
                      void updateDiscordSettings({
                        hiddenProjectKeys: checked
                          ? [...new Set([...current, project.key])]
                          : current.filter((key) => key !== project.key),
                      });
                    }}
                  />
                </label>
              ))
            )}
            {unknownHiddenKeys.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                <T>Projects that are currently disconnected remain hidden.</T>
              </p>
            ) : null}
          </div>
        </SettingsRow>
        <SettingsRow
          title={gt`Reset Discord preferences`}
          description={gt`Turn sharing off, clear the application ID and restore all privacy defaults.`}
          control={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setApplicationIdDraft(null);
                setIdleTimeoutDraft(null);
                void updateClientSettings({ discordPresence: DEFAULT_DISCORD_PRESENCE_SETTINGS });
              }}
            >
              <T>Reset to defaults</T>
            </Button>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function DiscordSettings() {
  return isElectron ? (
    <DiscordSettingsPanel />
  ) : (
    <SettingsPageContainer>
      <p className="text-sm text-muted-foreground">
        <T>Discord Rich Presence is available in the desktop app on the machine running Discord.</T>
      </p>
    </SettingsPageContainer>
  );
}
