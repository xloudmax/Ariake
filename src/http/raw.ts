/**
 * 通过原始 TCP / TLS 套接字收发字节 —— RAW HTTP 请求的底层实现。
 *
 * 与 fetch 不同,这里不对请求做任何规范化(不补 Host、不管 Content-Length、不自动解压),
 * 用户写什么字节就发什么字节,响应也原样返回。因此可以构造 fetch 禁止的请求头、畸形请求等。
 */
import { concatChunks } from "./encoding.ts";

/** RAW 请求参数。 */
export interface RawRequestOptions {
  host: string;
  port: number;
  tls: boolean;
  /** 要发送的原始字节(请求行 + 头 + 空行 + 体)。 */
  payload: Uint8Array;
  /** TLS 时用于 SNI / 证书校验的服务器名(默认取 host)。 */
  serverName?: string;
  connectTimeoutMs: number;
  /** 读取整个响应的总超时(毫秒)。 */
  readTimeoutMs: number;
  /** 读取的最大字节数,超过即截断。 */
  maxBytes: number;
}

/** RAW 响应结果。 */
export interface RawResponse {
  /** 收到的原始响应字节(可能因 maxBytes 截断)。 */
  bytes: Uint8Array;
  /** 因超过 maxBytes 而截断。 */
  truncated: boolean;
  /** 因读取超时而提前结束(此时拿到的是部分响应)。 */
  timedOut: boolean;
  /** 连接建立 + 收发的总耗时(毫秒)。 */
  elapsedMs: number;
}

const READ_CHUNK = 64 * 1024;

/** 给一个 promise 套上超时;超时则 reject。 */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** 把全部字节写入连接(处理可能的部分写)。 */
async function writeAll(conn: Deno.Conn, data: Uint8Array): Promise<void> {
  let written = 0;
  while (written < data.length) {
    const n = await conn.write(data.subarray(written));
    if (n === 0) {
      throw new Error("写入返回 0 字节,连接可能已断开");
    }
    written += n;
  }
}

/**
 * 建立连接、发送 payload、读取完整响应。
 *
 * 读取策略:循环读取直到对端关闭(EOF)、达到 maxBytes、或超过 readTimeoutMs 总超时。
 * 注意:对 keep-alive 的服务器,若不在请求头里声明 `Connection: close`,服务器不会主动关闭连接,
 * 此时会一直读到 readTimeoutMs 超时为止 —— 这是正常现象,建议 RAW 请求显式带上 `Connection: close`。
 */
export async function sendRaw(opts: RawRequestOptions): Promise<RawResponse> {
  const start = performance.now();

  const connectPromise: Promise<Deno.Conn> = opts.tls
    ? Deno.connectTls({
      hostname: opts.host,
      port: opts.port,
      ...(opts.serverName ? { serverName: opts.serverName } : {}),
    })
    : Deno.connect({ hostname: opts.host, port: opts.port });

  const conn = await withTimeout(
    connectPromise,
    opts.connectTimeoutMs,
    `连接 ${opts.host}:${opts.port} 超时(${opts.connectTimeoutMs}ms)`,
  );

  try {
    await writeAll(conn, opts.payload);

    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    let timedOut = false;

    // 整段读取的总超时:任一次 read 与该计时器竞速;计时器先到则结束读取。
    let readTimer = 0;
    const deadline = new Promise<"timeout">((resolve) => {
      readTimer = setTimeout(() => resolve("timeout"), opts.readTimeoutMs);
    });

    try {
      while (true) {
        const buf = new Uint8Array(READ_CHUNK);
        // 给 read 挂一个空 catch:超时后我们会 close 连接,使这个悬空的 read 拒绝,
        // 提前标记为已处理可避免「未处理的 Promise 拒绝」。
        const readPromise = conn.read(buf);
        readPromise.catch(() => {});
        const result = await Promise.race([readPromise, deadline]);

        if (result === "timeout") {
          timedOut = true;
          break;
        }
        if (result === null) {
          break; // 对端关闭,响应读完
        }
        const n = result;
        if (total + n > opts.maxBytes) {
          // 超过上限:只保留到上限为止,并标记截断(确实仍有更多数据)。
          const remaining = opts.maxBytes - total;
          chunks.push(buf.subarray(0, remaining));
          total += remaining;
          truncated = true;
          break;
        }
        chunks.push(buf.subarray(0, n));
        total += n;
      }
    } finally {
      clearTimeout(readTimer);
    }

    return {
      bytes: concatChunks(chunks, total),
      truncated,
      timedOut,
      elapsedMs: Math.round(performance.now() - start),
    };
  } finally {
    try {
      conn.close();
    } catch {
      // 连接可能已被对端关闭,忽略。
    }
  }
}
