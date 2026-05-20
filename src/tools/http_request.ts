/**
 * 工具：http_request —— 发送可高度自定义的 HTTP 请求（基于 fetch）。
 *
 * 能力：
 *   - 任意方法：GET / POST / PUT / DELETE / OPTIONS / PATCH / HEAD …
 *   - 自定义请求头（User-Agent、Accept-Encoding、Authorization 等），自定义查询参数；
 *   - 请求体支持 utf-8 / base64 / hex 三种输入编码（base64/hex 可携带任意二进制）；
 *   - 自定义返回呈现：text（按字符集解码）/ base64 / hex / hexdump / none；
 *   - 可把响应的「完整原始字节」写入文件。
 *
 * 注意：fetch 会自动处理压缩（按响应的 Content-Encoding 解压后再返回），并对少数请求头
 * （如 Host、Content-Length）有保留限制。若需要「线缆上的原始字节」或完全控制每个头，请用 raw_http_request。
 */
import type { McpServer } from "../deps.ts";
import { z } from "zod";
import { encodeInput, INPUT_ENCODINGS, OUTPUT_MODES } from "../http/encoding.ts";
import { presentBytes } from "../http/result.ts";

/** GET / HEAD 不允许带请求体。 */
const BODILESS_METHODS = new Set(["GET", "HEAD"]);

export function registerHttpRequestTool(server: McpServer): void {
  server.registerTool(
    "http_request",
    {
      title: "HTTP 请求",
      description:
        "发送可自定义方法、请求头、请求体的 HTTP(S) 请求；可选择响应的呈现方式（文本/base64/hex/hexdump）并把原始字节写入文件。",
      inputSchema: {
        url: z.string().url().describe("目标 URL（http 或 https）"),
        method: z.string().default("GET").describe(
          "HTTP 方法，如 GET、POST、PUT、DELETE、OPTIONS、PATCH、HEAD（大小写不敏感）",
        ),
        headers: z.record(z.string(), z.string()).optional().describe(
          '自定义请求头，例如 { "User-Agent": "...", "Accept-Encoding": "identity" }',
        ),
        query: z.record(z.string(), z.string()).optional().describe("追加到 URL 上的查询参数"),
        body: z.string().optional().describe("请求体内容（按 bodyEncoding 解释；GET/HEAD 会忽略）"),
        bodyEncoding: z.enum(INPUT_ENCODINGS).default("utf-8").describe(
          "如何把 body 字符串转成字节：utf-8 / base64 / hex",
        ),
        redirect: z.enum(["follow", "manual", "error"]).default("follow").describe(
          "重定向处理方式",
        ),
        timeoutMs: z.number().int().positive().default(30000).describe("整体请求超时（毫秒）"),
        outputMode: z.enum(OUTPUT_MODES).default("text").describe(
          "响应呈现：text（按字符集解码）/ base64 / hex / hexdump / none（不内联）",
        ),
        responseEncoding: z.string().default("utf-8").describe(
          "outputMode=text 时的字符集，如 utf-8、gbk、big5、shift_jis、latin1",
        ),
        maxInlineBytes: z.number().int().positive().default(65536).describe(
          "内联呈现的最大字节数，超出截断",
        ),
        outputFile: z.string().optional().describe("若提供，把响应的完整原始字节写入该文件路径"),
      },
    },
    async (input) => {
      try {
        const method = input.method.toUpperCase();

        // 组装 URL 与查询参数。
        const url = new URL(input.url);
        if (input.query) {
          for (const [k, v] of Object.entries(input.query)) {
            url.searchParams.append(k, v);
          }
        }

        // 组装请求体。
        let requestBody: Uint8Array | undefined;
        let droppedBody = false;
        if (input.body !== undefined) {
          if (BODILESS_METHODS.has(method)) {
            droppedBody = true;
          } else {
            requestBody = encodeInput(input.body, input.bodyEncoding);
          }
        }

        const started = performance.now();
        const res = await fetch(url, {
          method,
          headers: input.headers,
          // Uint8Array 的泛型默认含 SharedArrayBuffer，而 BodyInit 要求 ArrayBuffer 背景，故断言。
          body: requestBody as BodyInit | undefined,
          redirect: input.redirect,
          signal: AbortSignal.timeout(input.timeoutMs),
        });

        const bytes = new Uint8Array(await res.arrayBuffer());
        const elapsedMs = Math.round(performance.now() - started);

        // 收集响应头。
        const responseHeaders: Record<string, string> = {};
        for (const [k, v] of res.headers) {
          responseHeaders[k] = v;
        }
        const setCookie = typeof res.headers.getSetCookie === "function"
          ? res.headers.getSetCookie()
          : [];

        const present = await presentBytes(bytes, {
          mode: input.outputMode,
          charset: input.responseEncoding,
          maxInlineBytes: input.maxInlineBytes,
          outputFile: input.outputFile,
        });

        const structured = {
          status: res.status,
          statusText: res.statusText,
          url: res.url || url.href,
          ok: res.ok,
          redirected: res.redirected,
          requestMethod: method,
          responseHeaders,
          ...(setCookie.length ? { setCookie } : {}),
          responseBytes: bytes.length,
          outputMode: input.outputMode,
          responseEncoding: present.effectiveEncoding,
          ...(present.body !== undefined ? { body: present.body } : {}),
          truncated: present.truncated,
          ...(present.note ? { note: present.note } : {}),
          ...(present.file ? { file: present.file } : {}),
          elapsedMs,
        };

        return {
          content: [{ type: "text", text: renderSummary(structured, present.body, droppedBody) }],
          structuredContent: structured,
        };
      } catch (error) {
        const isTimeout = error instanceof Error && error.name === "TimeoutError";
        const text = isTimeout
          ? `请求超时（${input.timeoutMs}ms）`
          : `请求失败：${error instanceof Error ? error.message : String(error)}`;
        return {
          isError: true,
          content: [{ type: "text", text }],
        };
      }
    },
  );
}

/** 生成给人阅读的纯文本摘要。 */
function renderSummary(
  s: {
    status: number;
    statusText: string;
    url: string;
    redirected: boolean;
    responseBytes: number;
    responseHeaders: Record<string, string>;
    setCookie?: string[];
    file?: { path: string; bytesWritten: number; sha256: string };
    note?: string;
    truncated: boolean;
    responseEncoding: string;
  },
  body: string | undefined,
  droppedBody: boolean,
): string {
  const lines: string[] = [
    `${s.status} ${s.statusText}  （${s.responseBytes} 字节）`,
    `最终 URL：${s.url}${s.redirected ? "（发生重定向）" : ""}`,
  ];
  if (droppedBody) lines.push("提示：GET/HEAD 不支持请求体，已忽略 body。");
  if (s.note) lines.push(`提示：${s.note}`);
  if (s.file) {
    lines.push(
      `已写入文件：${s.file.path}（${s.file.bytesWritten} 字节，sha256=${s.file.sha256}）`,
    );
  }

  const headerBlock = Object.entries(s.responseHeaders).map(([k, v]) => `${k}: ${v}`).join("\n");
  let text = `${lines.join("\n")}\n\n--- 响应头 ---\n${headerBlock || "（无）"}`;
  if (s.setCookie?.length) {
    text += `\n--- Set-Cookie ---\n${s.setCookie.join("\n")}`;
  }
  if (body !== undefined) {
    text += `\n\n--- 响应体（${s.responseEncoding}${s.truncated ? "，已截断" : ""}） ---\n${body}`;
  }
  return text;
}
