import {
  DEFAULT_DISCORD_PRESENCE_SETTINGS,
  NodeId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  TurnItemId,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { deriveDiscordPresenceThread, discordProjectKey } from "./discordPresence.ts";
import {
  v2Now,
  v2Projection,
  v2ThreadId,
  v2ThreadShell,
} from "./state/orchestrationV2TestFixtures.ts";

const runId = RunId.make("presence-run");
const secret = "sk-test-private-message-DoNotPublish";
const thread = {
  ...v2ThreadShell,
  status: "running" as const,
  activeRunId: runId,
  latestRunStartedAt: v2Now,
};
const itemBase = {
  id: TurnItemId.make("presence-item"),
  threadId: v2ThreadId,
  runId,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "running" as const,
  title: secret,
  startedAt: v2Now,
  completedAt: null,
  updatedAt: v2Now,
};
const provider = {
  driver: ProviderDriverKind.make("codex"),
  instanceId: ProviderInstanceId.make("codex"),
};
const source = {
  environmentId: "local",
  thread,
  provider,
  settings: DEFAULT_DISCORD_PRESENCE_SETTINGS,
};

it("uses normalized event kinds across every provider without reading their content", () => {
  const cases = [
    {
      item: { ...itemBase, type: "reasoning" as const, text: secret, streaming: true },
      phase: "thinking",
    },
    {
      item: { ...itemBase, type: "command_execution" as const, input: secret, output: secret },
      phase: "commands",
    },
    {
      item: {
        ...itemBase,
        type: "file_change" as const,
        fileName: "C:\\Users\\private\\secret.ts",
        additions: 3,
        deletions: 1,
      },
      phase: "editing",
    },
    { item: { ...itemBase, type: "file_search" as const, pattern: secret }, phase: "searching" },
    { item: { ...itemBase, type: "web_search" as const, patterns: [secret] }, phase: "browsing" },
    {
      item: {
        ...itemBase,
        type: "dynamic_tool" as const,
        toolName: "Read",
        input: { path: secret },
      },
      phase: "reading",
    },
    {
      item: {
        ...itemBase,
        type: "dynamic_tool" as const,
        toolName: secret,
        input: { command: secret },
        toolSurface: "browser" as const,
      },
      phase: "browsing",
    },
    {
      item: {
        ...itemBase,
        type: "dynamic_tool" as const,
        toolName: secret,
        input: { command: secret },
      },
      phase: "running",
    },
  ];
  for (const kind of [
    "codex",
    "claudeAgent",
    "cursor",
    "grok",
    "opencode",
    "antigravity",
    "kiro",
    "pi",
    "muse",
    "fx",
    "acpRegistry",
    "devReplay",
    "unknown",
  ]) {
    for (const { item, phase } of cases) {
      const result = deriveDiscordPresenceThread({
        ...source,
        provider: {
          driver: ProviderDriverKind.make(kind),
          instanceId: ProviderInstanceId.make(kind),
        },
        detail: { ...v2Projection, turnItems: [item] },
      });
      expect(result.phase).toBe(phase);
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(JSON.stringify(result)).not.toContain("secret.ts");
      expect(result.startedAt).toBe(1_781_913_600_000);
    }
  }
  const stoppedItem = {
    ...itemBase,
    type: "command_execution" as const,
    input: secret,
    status: "completed" as const,
  };
  expect(
    deriveDiscordPresenceThread({
      ...source,
      detail: { ...v2Projection, turnItems: [stoppedItem] },
    }).phase,
  ).toBe("running");
});

it("keeps approval and question states accurate and counts background children once", () => {
  const pending = {
    id: RuntimeRequestId.make("request"),
    kind: "command" as const,
    createdAt: v2Now,
  };
  expect(
    deriveDiscordPresenceThread({
      ...source,
      thread: { ...thread, pendingRuntimeRequest: pending },
    }).phase,
  ).toBe("approval");
  expect(
    deriveDiscordPresenceThread({
      ...source,
      thread: { ...thread, pendingRuntimeRequest: { ...pending, kind: "user_input" } },
    }).phase,
  ).toBe("waiting");
  expect(
    deriveDiscordPresenceThread({
      ...source,
      thread: {
        ...thread,
        pendingRuntimeRequest: { ...pending, kind: "user_input", blocking: false },
      },
    }).phase,
  ).toBe("running");
  expect(deriveDiscordPresenceThread({ ...source, childApproval: true }).phase).toBe("approval");
  expect(
    deriveDiscordPresenceThread({
      ...source,
      thread: {
        ...thread,
        status: "idle",
        activeRunId: null,
        pendingRuntimeRequest: { ...pending, kind: "user_input", blocking: false },
      },
    }).phase,
  ).toBe("idle");
  const childId = NodeId.make("child");
  const result = deriveDiscordPresenceThread({
    ...source,
    childCount: 1,
    thread: {
      ...thread,
      blockedOnThreadWait: true,
      pendingBackgroundTasks: [{ kind: "subagent", taskId: childId }],
    },
    detail: {
      ...v2Projection,
      subagents: [
        {
          id: childId,
          threadId: v2ThreadId,
          runId,
          parentNodeId: NodeId.make("parent"),
          origin: "provider_native",
          createdBy: "agent",
          driver: provider.driver,
          providerInstanceId: provider.instanceId,
          providerThreadId: null,
          childThreadId: null,
          nativeTaskRef: null,
          prompt: secret,
          title: secret,
          model: null,
          status: "running",
          result: null,
          startedAt: v2Now,
          completedAt: null,
          updatedAt: v2Now,
        },
      ],
    },
  });
  expect(result.subagents).toBe(1);
  expect(result.phase).toBe("delegating");
  expect(JSON.stringify(result)).not.toContain(secret);
});

it("omits unselected extras and treats customized provider identities as generic", () => {
  const privateThread = { ...thread, title: secret, branch: secret };
  const ordinary = deriveDiscordPresenceThread({
    ...source,
    thread: privateThread,
    projectName: secret,
  });
  expect(ordinary).not.toHaveProperty("title");
  expect(ordinary).not.toHaveProperty("project");
  expect(ordinary).not.toHaveProperty("branch");
  expect(ordinary).not.toHaveProperty("diff");
  expect(ordinary).not.toHaveProperty("session");
  const custom = deriveDiscordPresenceThread({
    ...source,
    instance: { driver: provider.driver, config: { baseUrl: `https://${secret}.example` } },
  });
  expect(custom.provider).toBe("custom");
  expect(custom).not.toHaveProperty("model");
  expect(custom).not.toHaveProperty("effort");
  expect(discordProjectKey("a/b", "c")).not.toBe(discordProjectKey("a", "b/c"));
});
