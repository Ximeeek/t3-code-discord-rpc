import {
  DiscordPresenceSettings,
  DiscordPresenceSnapshot,
  type DiscordPresenceActivity,
  type DiscordPresencePhase,
  type DiscordPresenceThread,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const decodeSettings = Schema.decodeUnknownOption(DiscordPresenceSettings);
const decodeSnapshot = Schema.decodeUnknownOption(DiscordPresenceSnapshot);
const encoder = new TextEncoder();

const PROVIDERS: Readonly<Record<string, string>> = {
  codex: "Codex",
  claudeAgent: "Claude",
  cursor: "Cursor",
  grok: "Grok",
  opencode: "OpenCode",
  antigravity: "Antigravity",
  kiro: "Kiro",
  pi: "Pi",
  muse: "Muse Code",
  fx: "fx",
  acpRegistry: "Coding agent",
  devReplay: "Replay (dev)",
};

// Fixed names from the bundled manifest; remote catalogs and custom model labels are untrusted.
const MODELS: Readonly<Record<string, string>> = {
  "gpt-6.1-sol": "GPT-6.1 Sol",
  "gpt-6-astra": "GPT-6 Astra",
  "gpt-6-luna": "GPT-6 Luna",
  "gpt-6-sol": "GPT-6 Sol",
  "gpt-5.6-sol": "GPT-5.6 Sol",
  "gpt-5.6-terra": "GPT-5.6 Terra",
  "gpt-5.6-luna": "GPT-5.6 Luna",
  "gpt-5.5": "GPT-5.5",
  "gpt-5.4-mini": "GPT-5.4 Mini",
  "gpt-5.3-codex-spark": "GPT-5.3 Codex Spark",
  "gpt-daybreak-blue-latest": "GPT Daybreak Blue",
  "gpt-daybreak-red-latest": "GPT Daybreak Red",
  "claude-fable-5-2": "Claude Fable 5.2",
  "claude-opus-5-5": "Claude Opus 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-opus-5": "Claude Opus 5",
  "claude-opus-4-8": "Claude Opus 4.8",
  "claude-opus-4-7": "Claude Opus 4.7",
  "claude-opus-4-6": "Claude Opus 4.6",
  "claude-opus-4-5": "Claude Opus 4.5",
  "claude-sonnet-5": "Claude Sonnet 5",
  "claude-sonnet-4-6": "Claude Sonnet 4.6",
  "gemini-4-carbon": "Gemini 4 Carbon",
  "gemini-4-argon": "Gemini 4 Argon",
  "gemini-3.8-flash": "Gemini 3.8 Flash",
  "gemini-3.8-flash-high": "Gemini 3.8 Flash (High)",
  "gemini-3.8-flash-medium": "Gemini 3.8 Flash (Medium)",
  "gemini-3.8-flash-low": "Gemini 3.8 Flash (Low)",
  "grok-build-1": "Grok Build 1",
  "grok-build-1-fast": "Grok Build 1 Fast",
};

const EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]);
const HEADLINES: Readonly<Record<DiscordPresencePhase, string>> = {
  thinking: "Thinking",
  planning: "Planning",
  commands: "Running commands",
  editing: "Editing code",
  reading: "Reading code",
  searching: "Searching",
  browsing: "Browsing the web",
  approval: "Waiting for approval",
  waiting: "Waiting for your answer",
  delegating: "Delegating",
  running: "Working",
  idle: "Idle",
};

export function isDiscordApplicationId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{16,19}$/.test(value);
}

function truncate(text: string, limit = 128): string {
  let output = "";
  for (const character of text) {
    if (encoder.encode(output + character).byteLength > limit) break;
    output += character;
  }
  return output;
}

const UNSAFE_TEXT = [
  /[\p{Cc}\p{Cf}\p{Cs}]/u,
  /(?:https?|ftp|file|ssh|discord|mailto):|www\.|[a-z0-9-]+\.(?:[a-z]{2,})(?:\b|\/)/iu,
  /[\w.+-]+\s*@\s*[\w.-]+|@[\p{L}\p{N}_]/u,
  /(?:^|\s)(?:[a-z]:[\\/]|\\\\|\/|~[\\/])|(?:[\\/](?:users|home|etc|tmp|var)[\\/])/iu,
  /(?:^|[\s/\\])(?:\.env\b|[\w.-]+\.(?:env|pem|key|p12|pfx|sqlite|db|json|yaml|yml|toml|ts|tsx|js|jsx|py|rs|go|java|cpp|c|h|md|txt|log)\b)/iu,
  /\$\{?[A-Z_][A-Z0-9_]*|%[A-Z_][A-Z0-9_]*%/u,
  /(?:sk-(?:proj-)?|gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|ASIA|Bearer\s|eyJ)[\w/+=.-]*/u,
  /\b[0-9a-f]{20,}\b|[a-z0-9+/_=-]{40,}/iu,
  /(?:api[ _-]?key|access[ _-]?token|secret|password|credential|authorization|env)\s*[:=]/iu,
  /ignore\s+(?:all|previous|prior)|(?:system|developer|assistant)\s*[:>]|<\|[^>]*|BEGIN[ -].*PRIVATE[ -]KEY/iu,
];

export function redactPresenceText(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1_024) return null;
  const text = value.trim();
  if (text.length < 2 || text.normalize("NFKC") !== text) return null;
  if (UNSAFE_TEXT.some((pattern) => pattern.test(text))) return null;
  return truncate(text, 64);
}

function identity(thread: DiscordPresenceThread, settings: DiscordPresenceSettings) {
  const provider =
    thread.provider === undefined || !Object.hasOwn(PROVIDERS, thread.provider)
      ? undefined
      : PROVIDERS[thread.provider];
  const model =
    thread.model === undefined || !Object.hasOwn(MODELS, thread.model)
      ? undefined
      : MODELS[thread.model];
  return [
    settings.showModel ? (provider ?? "Coding agent") : null,
    settings.showModel
      ? provider === undefined
        ? "Custom model"
        : (model ?? "Custom model")
      : null,
    settings.showEffort && thread.effort !== undefined && EFFORTS.has(thread.effort)
      ? thread.effort
      : null,
  ].filter((part): part is string => part !== null);
}

function priority(thread: DiscordPresenceThread) {
  return thread.phase === "approval" ? 3 : thread.phase === "waiting" ? 2 : thread.running ? 1 : 0;
}

function activity(
  snapshot: DiscordPresenceSnapshot,
  settings: DiscordPresenceSettings,
): DiscordPresenceActivity | null {
  if (!settings.enabled || settings.hidden || !isDiscordApplicationId(settings.applicationId))
    return null;
  const hidden = new Set(settings.hiddenProjectKeys);
  const threads = snapshot.threads.filter((thread) => !hidden.has(thread.projectKey));
  if (threads.length === 0) return null;
  const selected = threads.reduce((best, thread) =>
    priority(thread) > priority(best) ||
    (priority(thread) === priority(best) && thread.updatedAt > best.updatedAt)
      ? thread
      : best,
  );
  const running = threads.filter((thread) => thread.running);
  if (
    running.length === 0 &&
    snapshot.now - snapshot.idleSince >= settings.idleTimeoutMinutes * 60_000
  )
    return null;
  const phase = selected.phase;
  const subagents = threads.reduce((total, thread) => total + thread.subagents, 0);
  const headline =
    phase === "delegating" && settings.showSubagents && subagents > 0
      ? `Delegating to ${subagents} subagent${subagents === 1 ? "" : "s"}`
      : HEADLINES[phase];
  const details = settings.showActivity
    ? truncate(`${headline}${running.length > 1 ? ` · ${running.length} threads running` : ""}`)
    : "Coding session";
  const fields = identity(selected, settings);
  const freeFields = [
    settings.showTitle ? redactPresenceText(selected.title) : null,
    settings.showProject ? redactPresenceText(selected.project) : null,
    settings.showBranch ? redactPresenceText(selected.branch) : null,
  ].filter((part): part is string => part !== null);
  fields.push(...freeFields);
  if (settings.showSubagents && subagents > 0 && phase !== "delegating")
    fields.push(`${subagents} subagent${subagents === 1 ? "" : "s"}`);
  if (settings.showDiffStats && selected.diff !== undefined) {
    fields.push(`${selected.diff.files} files +${selected.diff.added}/-${selected.diff.removed}`);
  }
  if (settings.showSessionStats && selected.session !== undefined)
    fields.push(`${selected.session.turns} turns`);
  const hover = freeFields.join(" · ");
  const start = selected.startedAt;
  return {
    type: 0,
    status_display_type: 2,
    details,
    ...(fields.length > 0 ? { state: truncate(fields.join(" · ")) } : {}),
    ...(settings.showElapsed && selected.running && start !== undefined && start <= snapshot.now
      ? { timestamps: { start: Math.floor(start / 1_000) } }
      : {}),
    assets: {
      large_image: "presence",
      large_text: hover.length > 0 ? truncate(hover) : "Agent Presence",
      ...(settings.showActivity
        ? { small_image: phase === "waiting" ? "approval" : phase, small_text: truncate(headline) }
        : {}),
    },
  };
}

export function buildDiscordPresence(
  snapshot: unknown,
  settings: unknown,
): DiscordPresenceActivity | null {
  const safeSettings = decodeSettings(settings);
  if (Option.isNone(safeSettings)) return null;
  const safeSnapshot = decodeSnapshot(snapshot);
  if (Option.isNone(safeSnapshot)) return null;
  return activity(safeSnapshot.value, safeSettings.value);
}
