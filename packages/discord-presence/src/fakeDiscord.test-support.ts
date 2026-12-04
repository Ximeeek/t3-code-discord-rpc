// @effect-diagnostics nodeBuiltinImport:off - The integration fixture exercises real Unix sockets and Windows named pipes.
import * as NodeNet from "node:net";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { encodeDiscordFrame } from "./ipc.ts";

export interface ReceivedFrame {
  readonly opcode: number;
  readonly body: unknown;
}

class Frames {
  #values: ReceivedFrame[] = [];
  #waiting: Array<(frame: ReceivedFrame) => void> = [];
  get pending() {
    return this.#values.length;
  }
  push(frame: ReceivedFrame) {
    const receive = this.#waiting.shift();
    if (receive === undefined) this.#values.push(frame);
    else receive(frame);
  }
  next(): Promise<ReceivedFrame> {
    const value = this.#values.shift();
    return value === undefined
      ? new Promise((resolve) => this.#waiting.push(resolve))
      : Promise.resolve(value);
  }
}

export async function fakeDiscord(
  options: {
    readonly fragmentReady?: boolean;
    readonly rejectActivity?: boolean;
    readonly manualReady?: boolean;
  } = {},
) {
  const directory = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "discord-presence-"));
  // oxlint-disable-next-line t3code/no-global-process-runtime -- The fixture deliberately chooses the host's real local IPC transport.
  const windows = process.platform === "win32";
  const path = windows
    ? `\\\\?\\pipe\\presence-test-${NodeCrypto.randomUUID()}`
    : NodePath.join(directory, "discord-ipc-0");
  const frames = new Frames();
  const sockets = new Set<NodeNet.Socket>();
  const disconnects = new Frames();
  const server = NodeNet.createServer((socket) => {
    sockets.add(socket);
    let buffer = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("close", () => {
      sockets.delete(socket);
      disconnects.push({ opcode: 2, body: null });
    });
    socket.on("data", (data) => {
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 8) {
        const length = buffer.readUInt32LE(4);
        if (buffer.length < 8 + length) return;
        const opcode = buffer.readUInt32LE(0);
        const body: unknown = JSON.parse(buffer.subarray(8, 8 + length).toString("utf8"));
        buffer = buffer.subarray(8 + length);
        frames.push({ opcode, body });
        if (opcode === 0 && !options.manualReady) {
          const ready = encodeDiscordFrame(1, {
            cmd: "DISPATCH",
            evt: "READY",
            data: { v: 1, user: { username: "never-forward-this" } },
          });
          if (options.fragmentReady) {
            socket.write(ready.subarray(0, 5));
            socket.write(ready.subarray(5));
          } else socket.write(ready);
        }
        if (opcode === 1 && typeof body === "object" && body !== null && "nonce" in body) {
          socket.write(
            encodeDiscordFrame(1, {
              cmd: "SET_ACTIVITY",
              evt: options.rejectActivity ? "ERROR" : null,
              nonce: body.nonce,
              data: options.rejectActivity ? { message: "SENSITIVE ERROR DO NOT SHOW" } : {},
            }),
          );
        }
      }
    });
  });
  const listen = async () => {
    server.listen(path);
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
  };
  await listen();
  const stop = async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return {
    path,
    frames,
    disconnects,
    send: (opcode: number, payload: unknown) => {
      for (const socket of sockets) socket.write(encodeDiscordFrame(opcode, payload));
    },
    raw: (payload: Buffer) => {
      for (const socket of sockets) socket.write(payload);
    },
    stop,
    restart: listen,
    async [Symbol.asyncDispose]() {
      await stop();
      await NodeFSP.rm(directory, { recursive: true, force: true });
    },
  };
}
