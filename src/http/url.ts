/**
 * URL 解析辅助：从 url 推断 RAW 请求所需的 host / port / 是否 TLS。
 */

/** 连接目标。 */
export interface Target {
  host: string;
  port: number;
  tls: boolean;
}

/**
 * 从 url 解析出连接目标。仅支持 http / https。
 * 未显式给出端口时，https 默认 443、http 默认 80。
 */
export function targetFromUrl(url: string): Target {
  const u = new URL(url);
  const tls = u.protocol === "https:";
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error(`不支持的协议：${u.protocol}（仅支持 http / https）`);
  }
  const port = u.port ? Number(u.port) : tls ? 443 : 80;
  return { host: u.hostname, port, tls };
}
