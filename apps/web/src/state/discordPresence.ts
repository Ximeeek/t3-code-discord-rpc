import {
  deriveDiscordPresenceThread,
  discordProjectKey,
  discordThreadIsRunning,
} from "@t3tools/client-runtime/discord-presence";
import type {
  DiscordPresenceSettings,
  DiscordPresenceSnapshot,
  DiscordPresenceStatus,
  DiscordPresenceThread,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import { getClientSettings, subscribeClientSettings } from "../hooks/useSettings";
import { environmentSummaries } from "./presentation";
import { serverEnvironment } from "./server";
import { environmentShell } from "./shell";
import { environmentThreadDetails } from "./threads";

const settingsAtom = Atom.make<DiscordPresenceSettings>((get) => {
  get.addFinalizer(subscribeClientSettings(() => get.setSelf(getClientSettings().discordPresence)));
  return getClientSettings().discordPresence;
});

const HIDDEN_STATUS: DiscordPresenceStatus = { state: "hidden", activity: null };

export const discordPresenceStatusAtom = Atom.make<DiscordPresenceStatus>((get) => {
  const bridge = window.desktopBridge?.discordPresence;
  const settings = get(settingsAtom);
  if (bridge === undefined || !settings.enabled || settings.hidden) return HIDDEN_STATUS;
  let current = true;
  get.addFinalizer(() => {
    current = false;
  });
  get.addFinalizer(bridge.onStatus((status) => get.setSelf(status)));
  void bridge
    .getStatus()
    .then((status) => {
      if (current) get.setSelf(status);
    })
    .catch(() => {
      if (current) get.setSelf({ state: "error", hint: "renderer-unavailable", activity: null });
    });
  return HIDDEN_STATUS;
}).pipe(Atom.withLabel("discord-presence-status"));

export const discordPresenceProjectsAtom = Atom.make((get) => {
  const projects: Array<{ key: string; name: string }> = [];
  for (const environmentId of get(environmentSummaries.connectedEnvironmentIdsAtom)) {
    const shell = get(environmentShell.stateValueAtom(environmentId));
    if (shell.status !== "live" || Option.isNone(shell.snapshot)) continue;
    for (const project of shell.snapshot.value.projects) {
      projects.push({ key: discordProjectKey(environmentId, project.id), name: project.title });
    }
  }
  return projects;
}).pipe(Atom.withLabel("discord-presence-projects"));

export const discordPresenceSnapshotAtom = Atom.make<DiscordPresenceSnapshot>((get) => {
  const settings = get(settingsAtom);
  const now = Date.now();
  const previous = Option.getOrNull(get.self<DiscordPresenceSnapshot>());
  if (!settings.enabled || settings.hidden) return { now, idleSince: now, threads: [] };
  // An idle clear from main invalidates the preview's clock without a ticking UI timer.
  get(discordPresenceStatusAtom);
  const threads: DiscordPresenceThread[] = [];
  for (const environmentId of get(environmentSummaries.connectedEnvironmentIdsAtom)) {
    const shell = get(environmentShell.stateValueAtom(environmentId));
    if (shell.status !== "live" || Option.isNone(shell.snapshot)) continue;
    const config = get(serverEnvironment.configValueAtom(environmentId));
    const snapshot = shell.snapshot.value;
    const projects = new Map(snapshot.projects.map((project) => [project.id, project.title]));
    const childrenByRoot = new Map<string, (typeof snapshot.threads)[number][]>();
    for (const child of snapshot.threads) {
      if (child.lineage.relationshipToParent !== "subagent" || !discordThreadIsRunning(child))
        continue;
      const root = child.lineage.rootThreadId;
      if (root === null) continue;
      const children = childrenByRoot.get(root) ?? [];
      children.push(child);
      childrenByRoot.set(root, children);
    }
    for (const thread of snapshot.threads) {
      if (
        thread.archivedAt !== null ||
        thread.deletedAt !== null ||
        thread.lineage.relationshipToParent === "subagent" ||
        settings.hiddenProjectKeys.includes(discordProjectKey(environmentId, thread.projectId))
      )
        continue;
      const children = childrenByRoot.get(thread.id) ?? [];
      const ref = { environmentId, threadId: thread.id };
      const detail =
        discordThreadIsRunning(thread) && get(environmentThreadDetails.statusAtom(ref)) === "live"
          ? (get(environmentThreadDetails.quietThreadAtom(ref))?.projection ?? undefined)
          : undefined;
      const provider = config?.providers.find(
        (entry) => entry.instanceId === thread.providerInstanceId,
      );
      const projectName = projects.get(thread.projectId);
      threads.push(
        deriveDiscordPresenceThread({
          environmentId,
          thread,
          settings,
          ...(projectName === undefined ? {} : { projectName }),
          ...(provider === undefined ? {} : { provider }),
          ...(config?.settings.providerInstances[thread.providerInstanceId] === undefined
            ? {}
            : {
                instance: config.settings.providerInstances[thread.providerInstanceId],
              }),
          ...(detail === undefined ? {} : { detail }),
          childCount: children.length,
          childApproval: children.some(
            (child) =>
              child.pendingRuntimeRequest !== null &&
              !["user_input", "auth_refresh", "dynamic_tool_call"].includes(
                child.pendingRuntimeRequest.kind,
              ),
          ),
        }),
      );
    }
  }
  const busy = threads.some((thread) => thread.running);
  const wasBusy = previous?.threads.some((thread) => thread.running) === true;
  return { now, idleSince: busy || wasBusy ? now : (previous?.idleSince ?? now), threads };
}).pipe(Atom.withLabel("discord-presence-snapshot"));
