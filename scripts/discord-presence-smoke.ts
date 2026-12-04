#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { DEFAULT_DISCORD_PRESENCE_SETTINGS } from "@t3tools/contracts";
import { buildDiscordPresence, isDiscordApplicationId } from "@t3tools/discord-presence/core";
import { connectDiscordIpc } from "@t3tools/discord-presence/ipc";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";

class DiscordSmokeError extends Schema.TaggedError<
  DiscordSmokeError,
  { readonly brand: unique symbol }
>()("DiscordSmokeError", { message: Schema.String }) {}

const command = Command.make(
  "discord-presence-smoke",
  {
    applicationId: Flag.String("application-id").pipe(
      Flag.withDescription("Your public Discord Application ID."),
    ),
    confirmPublic: Flag.Boolean("confirm-public").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Publish a generic Coding session card for 15 seconds, then clear it."),
    ),
  },
  Effect.fn("discordPresence.smoke")(function* ({ applicationId, confirmPublic }) {
    if (!confirmPublic || !isDiscordApplicationId(applicationId)) {
      return yield* new DiscordSmokeError({
        message:
          "Supply your 17–20 digit Application ID and --confirm-public to publish the temporary test card.",
      });
    }
    const now = yield* Clock.currentTimeMillis;
    const activity = buildDiscordPresence(
      {
        now,
        idleSince: now,
        threads: [
          {
            id: "smoke",
            projectKey: "smoke",
            phase: "idle",
            running: false,
            updatedAt: now,
            subagents: 0,
          },
        ],
      },
      {
        ...DEFAULT_DISCORD_PRESENCE_SETTINGS,
        enabled: true,
        applicationId,
        showActivity: false,
        showModel: false,
        showEffort: false,
        showElapsed: false,
        showSubagents: false,
      },
    );
    const connection = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => connectDiscordIpc({ applicationId }),
        catch: () =>
          new DiscordSmokeError({
            message:
              "Discord did not accept the connection. Open its desktop client and check your Application ID.",
          }),
      }),
      (client) =>
        Effect.promise(async () => {
          await client.setActivity(null).catch(() => {});
          client.close();
        }),
    );
    yield* Effect.tryPromise({
      try: () => connection.setActivity(activity),
      catch: () =>
        new DiscordSmokeError({
          message: "Discord rejected the test activity. Check your Application ID.",
        }),
    });
    yield* Console.log(
      "Discord acknowledged the generic test card. Inspect your profile; it clears in 15 seconds or on Ctrl+C.",
    );
    yield* Effect.sleep("15 seconds");
  }),
).pipe(
  Command.withDescription(
    "Opt-in local Discord smoke test. Never sends project or conversation data.",
  ),
);

if (import.meta.main) {
  Command.run(command, { version: "1.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    Effect.scoped,
    NodeRuntime.runMain,
  );
}
