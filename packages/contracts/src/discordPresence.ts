import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const limitedString = Schema.String.check(Schema.isMaxLength(1_024));
const count = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000_000_000 }));
const timestamp = Schema.Number.check(
  Schema.isBetween({ minimum: 0, maximum: 8_640_000_000_000_000 }),
);
const defaultBoolean = (value: boolean) =>
  Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(value)));

export const DiscordPresenceSettings = Schema.Struct({
  enabled: defaultBoolean(false),
  applicationId: Schema.String.check(Schema.isPattern(/^(?:|[1-9]\d{16,19})$/)).pipe(
    Schema.withDecodingDefault(Effect.succeed("")),
  ),
  hidden: defaultBoolean(false),
  showActivity: defaultBoolean(true),
  showModel: defaultBoolean(true),
  showEffort: defaultBoolean(true),
  showElapsed: defaultBoolean(true),
  showSubagents: defaultBoolean(true),
  showTitle: defaultBoolean(false),
  showProject: defaultBoolean(false),
  showBranch: defaultBoolean(false),
  showDiffStats: defaultBoolean(false),
  showSessionStats: defaultBoolean(false),
  idleTimeoutMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 120 })).pipe(
    Schema.withDecodingDefault(Effect.succeed(10)),
  ),
  hiddenProjectKeys: Schema.Array(limitedString)
    .check(Schema.isMaxLength(1_000))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
});
export type DiscordPresenceSettings = typeof DiscordPresenceSettings.Type;
export const DEFAULT_DISCORD_PRESENCE_SETTINGS = Schema.decodeSync(DiscordPresenceSettings)({});

export const DiscordPresencePhase = Schema.Literals([
  "thinking",
  "planning",
  "commands",
  "editing",
  "reading",
  "searching",
  "browsing",
  "approval",
  "waiting",
  "delegating",
  "running",
  "idle",
]);
export type DiscordPresencePhase = typeof DiscordPresencePhase.Type;

export const DiscordPresenceThread = Schema.Struct({
  id: limitedString,
  projectKey: limitedString,
  phase: DiscordPresencePhase,
  running: Schema.Boolean,
  updatedAt: timestamp,
  startedAt: Schema.optional(timestamp),
  provider: Schema.optional(limitedString),
  model: Schema.optional(limitedString),
  effort: Schema.optional(limitedString),
  subagents: count,
  title: Schema.optional(Schema.String),
  project: Schema.optional(Schema.String),
  branch: Schema.optional(Schema.String),
  diff: Schema.optional(Schema.Struct({ files: count, added: count, removed: count })),
  session: Schema.optional(Schema.Struct({ turns: count })),
});
export type DiscordPresenceThread = typeof DiscordPresenceThread.Type;

export const DiscordPresenceSnapshot = Schema.Struct({
  now: timestamp,
  idleSince: timestamp,
  threads: Schema.Array(DiscordPresenceThread).check(Schema.isMaxLength(2_000)),
});
export type DiscordPresenceSnapshot = typeof DiscordPresenceSnapshot.Type;

export const DiscordPresenceAssetKey = Schema.Literals([
  "presence",
  "thinking",
  "planning",
  "commands",
  "editing",
  "reading",
  "searching",
  "browsing",
  "approval",
  "delegating",
  "running",
  "idle",
]);

const activityText = Schema.String.check(Schema.isMaxLength(128));
export const DiscordPresenceActivity = Schema.Struct({
  type: Schema.Literal(0),
  status_display_type: Schema.Literal(2),
  details: Schema.optional(activityText),
  state: Schema.optional(activityText),
  timestamps: Schema.optional(Schema.Struct({ start: timestamp })),
  assets: Schema.Struct({
    large_image: Schema.Literal("presence"),
    large_text: Schema.optional(activityText),
    small_image: Schema.optional(DiscordPresenceAssetKey),
    small_text: Schema.optional(activityText),
  }),
});
export type DiscordPresenceActivity = typeof DiscordPresenceActivity.Type;

export const DiscordPresenceStatus = Schema.Struct({
  state: Schema.Literals(["connected", "not-running", "setup-required", "hidden", "error"]),
  hint: Schema.optional(
    Schema.Literals([
      "invalid-application",
      "connection-failed",
      "rejected",
      "renderer-unavailable",
    ]),
  ),
  activity: Schema.NullOr(DiscordPresenceActivity),
});
export type DiscordPresenceStatus = typeof DiscordPresenceStatus.Type;
