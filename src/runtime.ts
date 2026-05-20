/**
 * 运行时适配层：套接字、写文件、退出进程。
 *
 * 这里只用「通用的 node:* API」与 Web 全局（fetch、crypto、TextEncoder 等），不使用任何 Deno.* 接口。
 * 因为 Deno 同样支持 node: 内置模块，所以同一份代码在 Deno 与 Node.js 上都能直接运行；
 * 用 `deno bundle` 打包时，node:* 会保留为外部内置（由运行时提供），npm 依赖则被内联进产物。
 */
import type { Socket } from "node:net";
import { connect as netConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { writeFile } from "node:fs/promises";
import process from "node:process";

/** 统一的连接接口：按块拉取读取、整体写入、关闭。 */
export interface Conn {
  /** 读取下一块数据；对端关闭时返回 null。 */
  readChunk(): Promise<Uint8Array | null>;
  /** 写入全部字节（底层负责处理可能的半包写）。 */
  write(data: Uint8Array): Promise<void>;
  /** 关闭连接。 */
  close(): void;
}

/** 把 Node 的「事件推送式」套接字适配成统一的「按块拉取」接口。 */
class NodeConn implements Conn {
  #socket: Socket;
  #queue: Uint8Array[] = [];
  #ended = false;
  #error: Error | undefined;
  #waiter: { resolve: (v: Uint8Array | null) => void; reject: (e: Error) => void } | undefined;

  constructor(socket: Socket) {
    this.#socket = socket;

    socket.on("data", (chunk: Uint8Array) => {
      // Node 传来的 Buffer 可能来自内部缓冲池，复制一份以免后续被复用覆盖。
      const copy = new Uint8Array(chunk.length);
      copy.set(chunk);
      const w = this.#takeWaiter();
      if (w) w.resolve(copy);
      else this.#queue.push(copy);
    });

    const onEnd = () => {
      this.#ended = true;
      this.#takeWaiter()?.resolve(null);
    };
    socket.on("end", onEnd);
    socket.on("close", onEnd);

    socket.on("error", (err: Error) => {
      this.#error = err;
      this.#takeWaiter()?.reject(err);
    });
  }

  #takeWaiter() {
    const w = this.#waiter;
    this.#waiter = undefined;
    return w;
  }

  readChunk(): Promise<Uint8Array | null> {
    if (this.#queue.length > 0) return Promise.resolve(this.#queue.shift()!);
    if (this.#error) return Promise.reject(this.#error);
    if (this.#ended) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      this.#waiter = { resolve, reject };
    });
  }

  write(data: Uint8Array): Promise<void> {
    return new Promise((resolve, reject) => {
      this.#socket.write(data, (err?: Error | null) => (err ? reject(err) : resolve()));
    });
  }

  close(): void {
    try {
      this.#socket.destroy();
    } catch {
      // 忽略
    }
  }
}

function awaitConnect(socket: Socket, readyEvent: "connect" | "secureConnect"): Promise<Conn> {
  return new Promise<Conn>((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    socket.once("error", onError);
    socket.once(readyEvent, () => {
      socket.removeListener("error", onError);
      resolve(new NodeConn(socket));
    });
  });
}

/** 建立明文 TCP 连接。 */
export function connectTcp(host: string, port: number): Promise<Conn> {
  return awaitConnect(netConnect({ host, port }), "connect");
}

/** 建立 TLS 连接（serverName 用于 SNI / 证书校验）。 */
export function connectTls(host: string, port: number, serverName?: string): Promise<Conn> {
  return awaitConnect(tlsConnect({ host, port, servername: serverName }), "secureConnect");
}

/** 把字节写入文件（覆盖）。 */
export async function writeFileBytes(path: string, bytes: Uint8Array): Promise<void> {
  await writeFile(path, bytes);
}

/** 退出进程。 */
export function exit(code: number): void {
  process.exit(code);
}
