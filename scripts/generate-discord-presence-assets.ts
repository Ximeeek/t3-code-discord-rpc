#!/usr/bin/env node

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";
import sharp from "sharp";

const ASSETS = [
  ["presence", 1024],
  ["thinking", 1024],
  ["planning", 1024],
  ["commands", 1024],
  ["editing", 1024],
  ["reading", 1024],
  ["searching", 1024],
  ["browsing", 1024],
  ["approval", 1024],
  ["delegating", 1024],
  ["running", 1024],
  ["idle", 1024],
] as const;

class DiscordPresenceAssetRenderError extends Schema.TaggedError<DiscordPresenceAssetRenderError>()(
  "DiscordPresenceAssetRenderError",
  { asset: Schema.String, cause: Schema.Defect() },
) {}

class DiscordPresenceAssetMismatch extends Schema.TaggedError<DiscordPresenceAssetMismatch>()(
  "DiscordPresenceAssetMismatch",
  { asset: Schema.String },
) {
  override get message() {
    return `Regenerate the missing or stale Discord asset: ${this.asset}.png`;
  }
}

const renderAssets = Effect.fn("discordPresenceAssets.render")(function* (check: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.resolve(import.meta.dirname, "../assets/discord-presence");
  if (!check) yield* fs.makeDirectory(path.join(directory, "png"), { recursive: true });
  for (const [asset, size] of ASSETS) {
    const source = yield* fs.readFile(path.join(directory, "svg", `${asset}.svg`));
    const png = yield* Effect.tryPromise({
      try: () =>
        sharp(Buffer.from(source), { density: 96 })
          .resize(size, size)
          .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false })
          .toBuffer(),
      catch: (cause) => new DiscordPresenceAssetRenderError({ asset, cause }),
    });
    const output = path.join(directory, "png", `${asset}.png`);
    if (check) {
      if (!(yield* fs.exists(output))) {
        return yield* new DiscordPresenceAssetMismatch({ asset });
      }
      const existing = yield* fs.readFile(output);
      if (existing.length !== png.length || !existing.every((byte, index) => byte === png[index])) {
        return yield* new DiscordPresenceAssetMismatch({ asset });
      }
    } else {
      yield* fs.writeFile(output, png);
    }
    yield* Console.log(`${check ? "checked" : "wrote"} ${asset}.png (${size} × ${size})`);
  }
});

const command = Command.make(
  "generate-discord-presence-assets",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when committed PNGs differ from the SVG sources."),
    ),
  },
  ({ check }) => renderAssets(check),
).pipe(Command.withDescription("Render original Discord presence artwork from local SVG sources."));

if (import.meta.main) {
  Command.run(command, { version: "1.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
