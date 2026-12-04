import type {
  DiscordPresencePhase,
  DiscordPresenceSettings,
  DiscordPresenceThread,
  OrchestrationV2ThreadProjection,
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItem,
  ProviderInstanceConfig,
  ServerProvider,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import type { ThreadStructure } from "./state/models.ts";

const RUNNING = new Set(["queued", "preparing", "starting", "running"]);
const ACTIVE_WORK = new Set(["pending", "running", "waiting"]);
const READ_TOOLS = new Set(["Read", "read", "read_file", "read_file_tool", "view_file"]);
const SEARCH_TOOLS = new Set(["Grep", "Glob", "grep", "glob", "search", "search_files"]);

export function discordProjectKey(environmentId: string, projectId: string): string {
  return JSON.stringify([environmentId, projectId]);
}

export function discordThreadIsRunning(thread: OrchestrationV2ThreadShell): boolean {
  return (
    RUNNING.has(thread.activityRunStatus ?? thread.status) ||
    (thread.pendingRuntimeRequest !== null && thread.pendingRuntimeRequest.blocking !== false) ||
    thread.pendingBackgroundTasks?.some((task) => task.kind === "subagent" || task.awaited) === true
  );
}

function itemPhase(item: ThreadStructure["turnItems"][number]): DiscordPresencePhase | undefined {
  if (item.toolSurface === "browser") return "browsing";
  switch (item.type) {
    case "reasoning":
      return "thinking";
    case "proposed_plan":
    case "todo_list":
      return "planning";
    case "command_execution":
      return "commands";
    case "file_change":
      return "editing";
    case "file_search":
      return "searching";
    case "web_search":
      return "browsing";
    case "dynamic_tool":
      if (item.toolName !== null && READ_TOOLS.has(item.toolName)) return "reading";
      if (item.toolName !== null && SEARCH_TOOLS.has(item.toolName)) return "searching";
      return undefined;
    default:
      return undefined;
  }
}

function customized(instance: ProviderInstanceConfig | undefined): boolean {
  if (instance?.displayName !== undefined || (instance?.environment?.length ?? 0) > 0) return true;
  const config = instance?.config;
  return (
    config !== undefined &&
    config !== null &&
    (typeof config !== "object" || Object.keys(config).length > 0)
  );
}

export function deriveDiscordPresenceThread(input: {
  readonly environmentId: string;
  readonly thread: OrchestrationV2ThreadShell;
  readonly settings: DiscordPresenceSettings;
  readonly projectName?: string;
  readonly provider?: Pick<ServerProvider, "driver" | "instanceId">;
  readonly instance?: ProviderInstanceConfig;
  readonly detail?: OrchestrationV2ThreadProjection | ThreadStructure;
  readonly childCount?: number;
  readonly childApproval?: boolean;
}): DiscordPresenceThread {
  const { thread, detail, settings } = input;
  const running = discordThreadIsRunning(thread);
  const activeRun = detail?.runs.find((run) => run.id === thread.activeRunId);
  const runId = thread.activeRunId ?? (running ? thread.latestRunId : null);
  const activeItems =
    detail?.turnItems.filter((item) => item.runId === runId && ACTIVE_WORK.has(item.status)) ?? [];
  const activeSubagents = detail?.subagents.filter((agent) => ACTIVE_WORK.has(agent.status)) ?? [];
  const childIds = new Set<string>(activeSubagents.map((agent) => agent.childThreadId ?? agent.id));
  for (const task of thread.pendingBackgroundTasks ?? []) {
    if (task.kind === "subagent") childIds.add(task.childThreadId ?? task.taskId);
  }
  const subagents = Math.max(childIds.size, input.childCount ?? 0);
  const request = thread.pendingRuntimeRequest;
  const approval =
    input.childApproval === true ||
    (request !== null &&
      request.kind !== "user_input" &&
      request.kind !== "auth_refresh" &&
      request.kind !== "dynamic_tool_call");
  const waiting = request !== null && request.blocking !== false;
  const latest = [...activeItems]
    .sort((a, b) => b.ordinal - a.ordinal)
    .find((item) => itemPhase(item) !== undefined);
  const phase: DiscordPresencePhase = approval
    ? "approval"
    : waiting
      ? "waiting"
      : !running && subagents === 0
        ? "idle"
        : thread.blockedOnThreadWait && subagents > 0
          ? "delegating"
          : latest !== undefined
            ? (itemPhase(latest) ?? "running")
            : thread.interactionMode === "plan"
              ? "planning"
              : subagents > 0
                ? "delegating"
                : "running";
  const startedAt =
    thread.activityRunStartedAt ?? activeRun?.startedAt ?? thread.latestRunStartedAt;
  const selection = activeRun?.modelSelection ?? thread.modelSelection;
  const provider = input.provider;
  const custom =
    provider === undefined ||
    String(provider.instanceId) !== String(provider.driver) ||
    customized(input.instance);
  const effort = selection.options?.find((option) =>
    ["reasoningEffort", "reasoning_effort", "effort", "thinkingLevel", "thinking_level"].includes(
      option.id,
    ),
  )?.value;
  const result: DiscordPresenceThread = {
    id: JSON.stringify([input.environmentId, thread.id]),
    projectKey: discordProjectKey(input.environmentId, thread.projectId),
    phase,
    running: running || subagents > 0,
    updatedAt: DateTime.toEpochMillis(thread.updatedAt),
    ...(startedAt == null ? {} : { startedAt: DateTime.toEpochMillis(startedAt) }),
    provider: custom ? "custom" : provider.driver,
    ...(custom ? {} : { model: selection.model }),
    ...(typeof effort === "string" && !custom ? { effort } : {}),
    subagents,
    ...(settings.showTitle ? { title: thread.title } : {}),
    ...(settings.showProject && input.projectName !== undefined
      ? { project: input.projectName }
      : {}),
    ...(settings.showBranch && thread.branch !== null ? { branch: thread.branch } : {}),
  };
  const changes =
    settings.showDiffStats && detail !== undefined
      ? detail.turnItems.filter(
          (item): item is Extract<OrchestrationV2TurnItem, { type: "file_change" }> =>
            item.type === "file_change" && item.runId === runId,
        )
      : undefined;
  return {
    ...result,
    ...(changes === undefined
      ? {}
      : {
          diff: {
            files: new Set(changes.map((item) => item.fileName)).size,
            added: changes.reduce((sum, item) => sum + (item.additions ?? 0), 0),
            removed: changes.reduce((sum, item) => sum + (item.deletions ?? 0), 0),
          },
        }),
    ...(settings.showSessionStats && detail !== undefined
      ? {
          session: { turns: detail.runs.filter((run) => run.status === "completed").length },
        }
      : {}),
  };
}
