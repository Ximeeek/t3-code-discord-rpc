import { describe, expect, it } from "vite-plus/test";
import { connectDiscordIpc, discordIpcPaths, encodeDiscordFrame } from "./ipc.ts";
import { buildDiscordPresence } from "./core.ts";
import { fakeDiscord } from "./fakeDiscord.test-support.ts";
import { APPLICATION_ID, presenceSettings, presenceSnapshot } from "./fixtures.test-support.ts";

describe("Discord local IPC", () => {
  it("discovers all pipe indices and Unix sandbox locations in fallback order", () => {
    const windows = discordIpcPaths("win32", {});
    expect(windows).toHaveLength(10);
    expect(windows[0]).toBe("\\\\?\\pipe\\discord-ipc-0");
    expect(windows[9]).toBe("\\\\?\\pipe\\discord-ipc-9");
    const unix = discordIpcPaths("linux", {
      XDG_RUNTIME_DIR: "/run/user/1000",
      TMPDIR: "/private/tmp",
      TMP: "/other/tmp",
      TEMP: "/final/tmp",
    });
    const normalize = (path: string) => path.replaceAll("\\", "/");
    const paths = unix.map(normalize);
    // Windows path utilities cannot synthesize Unix roots, so the platform path test also checks their relative order.
    expect(paths.some((path) => path.endsWith("snap.discord/discord-ipc-9"))).toBe(true);
    expect(paths.some((path) => path.endsWith("app/com.discordapp.Discord/discord-ipc-0"))).toBe(
      true,
    );
    expect(paths.indexOf(paths.find((path) => path.endsWith("/discord-ipc-0")) ?? "")).toBe(0);
    expect(() => encodeDiscordFrame(1, "x".repeat(65_536))).toThrow();
  });

  it("handshakes over a real local socket, handles fragments and ping, then sets and clears", async () => {
    await using discord = await fakeDiscord({ fragmentReady: true });
    const connection = await connectDiscordIpc({
      applicationId: APPLICATION_ID,
      paths: [discord.path],
      pid: 123,
    });
    try {
      expect(await discord.frames.next()).toEqual({
        opcode: 0,
        body: { v: 1, client_id: APPLICATION_ID },
      });
      discord.send(3, { nonce: "ping-with-no-user-data" });
      expect(await discord.frames.next()).toEqual({
        opcode: 4,
        body: { nonce: "ping-with-no-user-data" },
      });
      const activity = buildDiscordPresence(presenceSnapshot(), presenceSettings());
      await connection.setActivity(activity);
      const set = await discord.frames.next();
      expect(set).toMatchObject({
        opcode: 1,
        body: { cmd: "SET_ACTIVITY", args: { pid: 123, activity } },
      });
      expect(JSON.stringify(set)).not.toContain("never-forward-this");
      await connection.setActivity(null);
      expect(await discord.frames.next()).toMatchObject({ body: { args: { activity: null } } });
    } finally {
      connection.close();
    }
  });

  it("surfaces only a fixed error code when Discord rejects a payload", async () => {
    await using discord = await fakeDiscord({ rejectActivity: true });
    const connection = await connectDiscordIpc({
      applicationId: APPLICATION_ID,
      paths: [discord.path],
    });
    try {
      await expect(connection.setActivity(null)).rejects.toMatchObject({
        code: "rejected",
        message: "Discord IPC rejected",
      });
    } finally {
      connection.close();
    }
  });

  it("closes terminal and oversized frames and reports disconnect exactly once", async () => {
    for (const invalid of [
      encodeDiscordFrame(2, { message: "private-error" }),
      Buffer.from([1, 0, 0, 0, 255, 255, 255, 127]),
    ]) {
      await using discord = await fakeDiscord();
      const disconnected = Promise.withResolvers<void>();
      let count = 0;
      const connection = await connectDiscordIpc({
        applicationId: APPLICATION_ID,
        paths: [discord.path],
        onDisconnect: () => {
          count++;
          disconnected.resolve();
        },
      });
      discord.raw(invalid);
      await disconnected.promise;
      expect(count).toBe(1);
      await expect(connection.setActivity(null)).rejects.toMatchObject({ code: "unavailable" });
      connection.close();
      expect(count).toBe(1);
    }
  });

  it("rejects invalid IDs without opening any socket and falls through missing candidates", async () => {
    await expect(connectDiscordIpc({ applicationId: "0", paths: [] })).rejects.toMatchObject({
      code: "rejected",
    });
    await using discord = await fakeDiscord();
    const connection = await connectDiscordIpc({
      applicationId: APPLICATION_ID,
      paths: [`${discord.path}-missing`, discord.path],
    });
    expect(await discord.frames.next()).toMatchObject({ opcode: 0 });
    connection.close();
  });
});
