/**
 * 跨运行时适配层:让同一份代码在 Deno 与 Node.js 上都能运行。
 *
 * 把「运行时相关」的操作(套接字连接、写文件、退出进程)集中抽象到这里;
 * 上层模块(raw.ts / result.ts / main.ts)只依赖本模块,不直接调用 Deno.* 或 node:*。
 * 打包(esbuild)成 Node 产物时,Deno 分支不会在 Node 上执行(由 isDeno 守卫),
 * node:net / node:tls / node:fs 则作为 Node 内置模块按需动态加载。
 */

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;

/** 当前运行时是否为 Deno。 */
export const isDeno = typeof D?.version?.deno === "string";

/** 统一的连接接口:按块拉取读取、整体写入、关闭。 */
export interface Conn {
  /** 读取下一块数据;对端关闭时返回 null。 */
  readChunk(): Promise<Uint8Array | null>;
  /** 写入全部字节(内部处理可能的半包写)。 */
  write(data: Uint8Array): Promise<void>;
  /** 关闭连接。 */
  close(): void;
}

const READ_CHUNK = 64 * 1024;

// ---------------- Deno 实现 ----------------

class DenoConn implements Conn {
  // deno-lint-ignore no-explicit-any
  #conn: any;
  // deno-lint-ignore no-explicit-any
  constructor(conn: any) {
    this.#conn = conn;
  }
  async readChunk(): Promise<Uint8Array | null> {
    const buf = new Uint8Array(READ_CHUNK);
    const n = await this.#conn.read(buf);
    return n === null ? null : buf.subarray(0, n);
  }
  async write(data: Uint8Array): Promise<void> {
    let written = 0;
    while (written < data.length) {
      const n = await this.#conn.write(data.subarray(written));
      if (n === 0) throw new Error("写入返回 0 字节,连接可能已断开");
      written += n;
    }
  }
  close(): void {
    try {
      this.#conn.close();
    } catch {
      // 连接可能已被对端关闭,忽略。
    }
  }
}

// ---------------- Node 实现 ----------------

// deno-lint-ignore no-explicit-any
type NodeSocket = any;

/** 把 Node 的「事件推送式」套接字适配成统一的「按块拉取」接口。 */
class NodeConn implements Conn {
  #socket: NodeSocket;
  #queue: Uint8Array[] = [];
  #ended = false;
  #error: Error | undefined;
  #waiter: { resolve: (v: Uint8Array | null) => void; reject: (e: Error) => void } | undefined;

  constructor(socket: NodeSocket) {
    this.#socket = socket;

    socket.on("data", (chunk: Uint8Array) => {
      // Node 传来的 Buffer 可能来自内部缓冲池,复制一份以免后续被复用覆盖。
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

function nodeConnect(makeSocket: () => NodeSocket, readyEvent: string): Promise<Conn> {
  return new Promise<Conn>((resolve, reject) => {
    const socket = makeSocket();
    const onError = (err: Error) => reject(err);
    socket.once("error", onError);
    socket.once(readyEvent, () => {
      socket.removeListener("error", onError);
      resolve(new NodeConn(socket));
    });
  });
}

// ---------------- 对外 API ----------------

/** 建立明文 TCP 连接。 */
export async function connectTcp(host: string, port: number): Promise<Conn> {
  if (isDeno) {
    return new DenoConn(await D.connect({ hostname: host, port }));
  }
  const net = await import("node:net");
  return await nodeConnect(() => net.connect({ host, port }), "connect");
}

/** 建立 TLS 连接(serverName 用于 SNI / 证书校验)。 */
export async function connectTls(host: string, port: number, serverName?: string): Promise<Conn> {
  if (isDeno) {
    return new DenoConn(
      await D.connectTls({ hostname: host, port, ...(serverName ? { serverName } : {}) }),
    );
  }
  const tls = await import("node:tls");
  return await nodeConnect(
    () => tls.connect({ host, port, servername: serverName }),
    "secureConnect",
  );
}

/** 把字节写入文件(覆盖)。 */
export async function writeFileBytes(path: string, bytes: Uint8Array): Promise<void> {
  if (isDeno) {
    await D.writeFile(path, bytes);
    return;
  }
  const fs = await import("node:fs/promises");
  await fs.writeFile(path, bytes);
}

/** 退出进程。 */
export function exit(code: number): void {
  if (isDeno) {
    D.exit(code);
  } else {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).process?.exit(code);
  }
}
