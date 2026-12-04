import {
  type DiscordPresenceActivity,
  type DiscordPresencePhase,
  type DiscordPresenceSettings,
  type DiscordPresenceSnapshot,
} from "@t3tools/contracts";
import { buildDiscordPresence } from "@t3tools/discord-presence/core";
import { msg, T, useGT, useMessages } from "gt-react";
import { Clock3Icon, EyeOffIcon } from "lucide-react";
import { useState } from "react";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

const APPLICATION_NAME = "Agent Presence";
const presenceArtwork = new URL(
  "../../../../../assets/discord-presence/svg/presence.svg",
  import.meta.url,
).href;
const STATE_ARTWORK = {
  thinking: new URL("../../../../../assets/discord-presence/svg/thinking.svg", import.meta.url)
    .href,
  planning: new URL("../../../../../assets/discord-presence/svg/planning.svg", import.meta.url)
    .href,
  commands: new URL("../../../../../assets/discord-presence/svg/commands.svg", import.meta.url)
    .href,
  editing: new URL("../../../../../assets/discord-presence/svg/editing.svg", import.meta.url).href,
  reading: new URL("../../../../../assets/discord-presence/svg/reading.svg", import.meta.url).href,
  searching: new URL("../../../../../assets/discord-presence/svg/searching.svg", import.meta.url)
    .href,
  browsing: new URL("../../../../../assets/discord-presence/svg/browsing.svg", import.meta.url)
    .href,
  approval: new URL("../../../../../assets/discord-presence/svg/approval.svg", import.meta.url)
    .href,
  delegating: new URL("../../../../../assets/discord-presence/svg/delegating.svg", import.meta.url)
    .href,
  running: new URL("../../../../../assets/discord-presence/svg/running.svg", import.meta.url).href,
  idle: new URL("../../../../../assets/discord-presence/svg/idle.svg", import.meta.url).href,
} as const;

const SAMPLE_STATES = [
  { value: "thinking", label: msg("Thinking") },
  { value: "planning", label: msg("Planning") },
  { value: "commands", label: msg("Running commands") },
  { value: "editing", label: msg("Editing code") },
  { value: "reading", label: msg("Reading code") },
  { value: "searching", label: msg("Searching") },
  { value: "browsing", label: msg("Browsing the web") },
  { value: "approval", label: msg("Waiting for approval") },
  { value: "waiting", label: msg("Waiting for your answer") },
  { value: "delegating", label: msg("Delegating") },
  { value: "running", label: msg("Working") },
  { value: "idle", label: msg("Idle") },
  { value: "multiple", label: msg("Multiple running threads") },
] as const;

type PreviewState = "live" | DiscordPresencePhase | "multiple";

function sampleSnapshot(
  now: number,
  state: Exclude<PreviewState, "live">,
): DiscordPresenceSnapshot {
  const phase = state === "multiple" ? "commands" : state;
  const thread = {
    id: "sample-thread",
    projectKey: "sample/project",
    phase,
    running: phase !== "idle",
    updatedAt: now,
    startedAt: Math.max(0, now - 125_000),
    provider: "codex",
    model: "gpt-6.1-sol",
    effort: "high",
    subagents: phase === "delegating" ? 3 : 0,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- the sample stands for a user-authored thread title, which remains English.
    title: "Improve the workspace",
    project: "Sample project",
    branch: "feature/presence",
    diff: { files: 3, added: 42, removed: 8 },
    session: { turns: 4 },
  };
  return {
    now,
    idleSince: now,
    threads:
      state === "multiple"
        ? [thread, { ...thread, id: "sample-second", updatedAt: Math.max(0, now - 1_000) }]
        : [thread],
  };
}

function elapsedLabel(now: number, start: number): string {
  const seconds = Math.max(0, Math.floor(now / 1_000 - start));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function DiscordPresenceCard({
  activity,
  now,
}: {
  activity: DiscordPresenceActivity | null;
  now: number;
}) {
  const gt = useGT();
  return (
    <div
      role="group"
      aria-label={gt`Discord activity card`}
      className="rounded-xl border border-border/60 bg-muted/30 p-4"
    >
      {activity ? (
        <div className="flex items-start gap-4">
          <div className="relative shrink-0">
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    tabIndex={0}
                    aria-label={gt`Application artwork description`}
                    className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                }
              >
                <img src={presenceArtwork} alt="" className="size-16 rounded-xl" />
              </TooltipTrigger>
              <TooltipPopup>{activity.assets.large_text}</TooltipPopup>
            </Tooltip>
            {activity.assets.small_image && activity.assets.small_image !== "presence" ? (
              <div className="absolute -right-1 -bottom-1">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <span
                        tabIndex={0}
                        aria-label={gt`Activity icon description`}
                        className="block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      />
                    }
                  >
                    <img
                      src={STATE_ARTWORK[activity.assets.small_image]}
                      alt=""
                      className="size-6 rounded-full border-2 border-card"
                    />
                  </TooltipTrigger>
                  <TooltipPopup>{activity.assets.small_text}</TooltipPopup>
                </Tooltip>
              </div>
            ) : null}
          </div>
          <div className="min-w-0 space-y-1 text-xs leading-relaxed">
            <p className="font-semibold tracking-wide text-muted-foreground uppercase">
              <T>Playing</T>
            </p>
            <p className="text-sm font-semibold text-foreground">{APPLICATION_NAME}</p>
            {activity.details ? (
              <p className="break-words text-foreground">{activity.details}</p>
            ) : null}
            {activity.state ? (
              <p className="break-words text-secondary-label">{activity.state}</p>
            ) : null}
            {activity.timestamps ? (
              <p className="flex items-center gap-1.5 text-muted-foreground">
                <Clock3Icon aria-hidden className="size-3" />
                <span className="font-mono tabular-nums">{gt`${{ duration: elapsedLabel(now, activity.timestamps.start) }} elapsed`}</span>
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex min-h-24 items-center gap-3 text-sm text-muted-foreground">
          <EyeOffIcon aria-hidden className="size-5 shrink-0" />
          <p>
            <T>No activity is shared.</T>
          </p>
        </div>
      )}
    </div>
  );
}

export function DiscordPresencePreview({
  settings,
  snapshot,
  sentActivity,
  connected,
}: {
  settings: DiscordPresenceSettings;
  snapshot: DiscordPresenceSnapshot;
  sentActivity: DiscordPresenceActivity | null;
  connected: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const [selected, setSelected] = useState<PreviewState>("live");
  const selectedSample = SAMPLE_STATES.find((sample) => sample.value === selected);
  const source = selected === "live" ? snapshot : sampleSnapshot(snapshot.now, selected);
  const activity = buildDiscordPresence(source, settings);
  const queued =
    selected === "live" && connected && JSON.stringify(activity) !== JSON.stringify(sentActivity);
  return (
    <div className="space-y-3 px-3 py-4 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium">
          <T>Live preview</T>
        </p>
        <div className="w-56 max-w-full">
          <Select
            value={selected}
            onValueChange={(value) => {
              if (value) setSelected(value);
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Preview state`}>
              <SelectValue>
                {selectedSample ? m(selectedSample.label) : <T>Current activity</T>}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value="live">
                <T>Current activity</T>
              </SelectItem>
              {SAMPLE_STATES.map((sample) => (
                <SelectItem key={sample.value} value={sample.value}>
                  {m(sample.label)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      </div>
      <DiscordPresenceCard activity={activity} now={snapshot.now} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {selected === "live"
          ? gt`This is the activity prepared for Discord. Updates are coalesced for at least 15 seconds; the elapsed timer keeps its original start.`
          : gt`Sample only. Changing this selector never sends sample activity to Discord.`}
      </p>
      {queued ? (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer rounded-md py-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <T>Update queued. See the last activity sent.</T>
          </summary>
          <div className="pt-2">
            <DiscordPresenceCard activity={sentActivity} now={snapshot.now} />
          </div>
        </details>
      ) : null}
      <p className="text-xs text-muted-foreground">
        <T>The application name and artwork on your profile come from your Discord application.</T>
      </p>
    </div>
  );
}
