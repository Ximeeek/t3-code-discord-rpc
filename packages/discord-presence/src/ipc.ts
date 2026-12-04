// @effect-diagnostics nodeBuiltinImport:off - Discord's local framed transport is isolated behind this Node-only adapter.
// @effect-diagnostics globalTimers:off - Socket deadlines own their Node timer handles and cancel them on every terminal path.
import * as NodeNet from "node:net";
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";
import type { DiscordPresenceActivity } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { isDiscordApplicationId } from "./core.ts";

const MAX_FRAME_BYTES = 65_536;
const HANDSHAKE_TIMEOUT_MS = 3_000;
const REQUEST_TIMEOUT_MS = 5_000;

export class DiscordIpcError extends Schema.TaggedError<
  DiscordIpcError,
  { readonly brand: unique symbol }
>()("DiscordIpcError", {
  code: Schema.Literals(["unavailable", "rejected", "protocol"]),
}) {
  override get message() {
    return `Discord IPC ${this.code}`;
  }
}
export const isDiscordIpcError = Schema.is(DiscordIpcError);

export function discordIpcPaths(
  // oxlint-disable-next-line t3code/no-global-process-runtime -- This local socket adapter also accepts an explicit platform for deterministic discovery tests.
  platform = process.platform,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): readonly string[] {
  if (platform === "win32")
    return Array.from({ length: 10 }, (_, index) => `\\\\?\\pipe\\discord-ipc-${index}`);
  const directories = [
    ...new Set(
      [
        environment.XDG_RUNTIME_DIR,
        environment.TMPDIR,
        environment.TMP,
        environment.TEMP,
        "/tmp",
      ].filter(
        (directory): directory is string =>
          directory !== undefined && NodePath.isAbsolute(directory),
      ),
    ),
  ];
  const roots = directories.flatMap((directory) => [
    directory,
    NodePath.join(directory, "app", "com.discordapp.Discord"),
    NodePath.join(directory, "app", "com.discordapp.DiscordCanary"),
    NodePath.join(directory, "app", "com.discordapp.DiscordPTB"),
    NodePath.join(directory, "snap.discord"),
    NodePath.join(directory, "snap.discord-canary"),
    NodePath.join(directory, "snap.discord-ptb"),
  ]);
  return roots.flatMap((root) =>
    Array.from({ length: 10 }, (_, index) => NodePath.join(root, `discord-ipc-${index}`)),
  );
}

export function encodeDiscordFrame(opcode: number, payload: unknown): Buffer {
  const data = Buffer.from(JSON.stringify(payload), "utf8");
  if (data.length > MAX_FRAME_BYTES) throw new DiscordIpcError({ code: "protocol" });
  const frame = Buffer.allocUnsafe(8 + data.length);
  frame.writeUInt32LE(opcode, 0);
  frame.writeUInt32LE(data.length, 4);
  data.copy(frame, 8);
  return frame;
}

export interface DiscordIpcConnection {
  readonly setActivity: (activity: DiscordPresenceActivity | null) => Promise<void>;
  readonly close: () => void;
}

function connectPath(options: {
  readonly applicationId: string;
  readonly path: string;
  readonly pid: number;
  readonly onDisconnect: () => void;
  readonly signal?: AbortSignal;
}): Promise<DiscordIpcConnection> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted === true) {
      reject(new DiscordIpcError({ code: "unavailable" }));
      return;
    }
    const socket = NodeNet.createConnection(options.path);
    let ready = false;
    let closed = false;
    let buffer = Buffer.alloc(0);
    const pending = new Map<
      string,
      {
        readonly resolve: () => void;
        readonly reject: (error: DiscordIpcError) => void;
        readonly timer: ReturnType<typeof setTimeout>;
      }
    >();
    const deadline = setTimeout(
      () => fail(new DiscordIpcError({ code: "unavailable" })),
      HANDSHAKE_TIMEOUT_MS,
    );
    deadline.unref();
    const fail = (error: DiscordIpcError) => {
      if (closed) return;
      closed = true;
      options.signal?.removeEventListener("abort", onAbort);
      clearTimeout(deadline);
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.reject(error);
      }
      pending.clear();
      socket.destroy();
      if (ready) options.onDisconnect();
      else reject(error);
    };
    const onAbort = () => fail(new DiscordIpcError({ code: "unavailable" }));
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const write = (opcode: number, payload: unknown) => {
      if (closed || socket.destroyed) throw new DiscordIpcError({ code: "unavailable" });
      socket.write(encodeDiscordFrame(opcode, payload), (error) => {
        if (error !== null && error !== undefined)
          fail(new DiscordIpcError({ code: "unavailable" }));
      });
    };
    const connection: DiscordIpcConnection = {
      setActivity: (activity) =>
        new Promise<void>((resolveRequest, rejectRequest) => {
          if (!ready || closed) {
            rejectRequest(new DiscordIpcError({ code: "unavailable" }));
            return;
          }
          const nonce = NodeCrypto.randomUUID();
          const timer = setTimeout(
            () => fail(new DiscordIpcError({ code: "unavailable" })),
            REQUEST_TIMEOUT_MS,
          );
          timer.unref();
          pending.set(nonce, { resolve: resolveRequest, reject: rejectRequest, timer });
          try {
            write(1, { cmd: "SET_ACTIVITY", args: { pid: options.pid, activity }, nonce });
          } catch {
            fail(new DiscordIpcError({ code: "unavailable" }));
          }
        }),
      close: () => fail(new DiscordIpcError({ code: "unavailable" })),
    };
    const receive = (opcode: number, data: Buffer) => {
      if (opcode === 2) {
        fail(new DiscordIpcError({ code: "rejected" }));
        return;
      }
      if (opcode === 3) {
        const frame = Buffer.allocUnsafe(8 + data.length);
        frame.writeUInt32LE(4, 0);
        frame.writeUInt32LE(data.length, 4);
        data.copy(frame, 8);
        socket.write(frame);
        return;
      }
      if (opcode === 4) return;
      if (opcode !== 1) {
        fail(new DiscordIpcError({ code: "protocol" }));
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(data.toString("utf8"));
      } catch {
        fail(new DiscordIpcError({ code: "protocol" }));
        return;
      }
      if (typeof message !== "object" || message === null || !("evt" in message)) {
        fail(new DiscordIpcError({ code: "protocol" }));
        return;
      }
      if (!ready) {
        if (message.evt !== "READY") {
          fail(new DiscordIpcError({ code: "rejected" }));
          return;
        }
        ready = true;
        clearTimeout(deadline);
        resolve(connection);
        return;
      }
      if (!("nonce" in message) || typeof message.nonce !== "string") return;
      const request = pending.get(message.nonce);
      if (request === undefined) return;
      pending.delete(message.nonce);
      clearTimeout(request.timer);
      if (message.evt === "ERROR") request.reject(new DiscordIpcError({ code: "rejected" }));
      else request.resolve();
    };
    socket.on("connect", () => {
      try {
        write(0, { v: 1, client_id: options.applicationId });
      } catch {
        fail(new DiscordIpcError({ code: "unavailable" }));
      }
    });
    socket.on("data", (data) => {
      if (buffer.length + data.length > MAX_FRAME_BYTES * 2) {
        fail(new DiscordIpcError({ code: "protocol" }));
        return;
      }
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 8) {
        if (closed) return;
        const length = buffer.readUInt32LE(4);
        if (length > MAX_FRAME_BYTES) {
          fail(new DiscordIpcError({ code: "protocol" }));
          return;
        }
        if (buffer.length < 8 + length) return;
        const opcode = buffer.readUInt32LE(0);
        const body = buffer.subarray(8, 8 + length);
        buffer = buffer.subarray(8 + length);
        receive(opcode, body);
      }
    });
    socket.on("error", () => fail(new DiscordIpcError({ code: "unavailable" })));
    socket.on("end", () => fail(new DiscordIpcError({ code: "unavailable" })));
    socket.on("close", () => fail(new DiscordIpcError({ code: "unavailable" })));
  });
}

export async function connectDiscordIpc(options: {
  readonly applicationId: string;
  readonly paths?: readonly string[];
  readonly pid?: number;
  readonly onDisconnect?: () => void;
  readonly signal?: AbortSignal;
}): Promise<DiscordIpcConnection> {
  if (!isDiscordApplicationId(options.applicationId))
    throw new DiscordIpcError({ code: "rejected" });
  for (const path of options.paths ?? discordIpcPaths()) {
    if (options.signal?.aborted === true) throw new DiscordIpcError({ code: "unavailable" });
    try {
      return await connectPath({
        applicationId: options.applicationId,
        path,
        pid: options.pid ?? process.pid,
        onDisconnect: options.onDisconnect ?? (() => {}),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
    } catch (error) {
      if (isDiscordIpcError(error) && error.code === "rejected") throw error;
    }
  }
  throw new DiscordIpcError({ code: "unavailable" });
}
