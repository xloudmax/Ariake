/**
 * 工具：raw_http_request —— 通过原始 TCP / TLS 套接字发送 RAW HTTP 请求。
 *
 * 用户自行编写完整的请求报文（请求行 + 头 + 空行 + 体），逐字节原样发送，响应也原样返回。
 * 适用于：构造 fetch 禁止的请求头、发送畸形/非标准请求、需要拿到「线缆上的原始字节」（不解压、不规范化）。
 *
 * 提示：对 keep-alive 服务器请在头里显式加 `Connection: close`，否则会一直读到 readTimeoutMs 超时。
 */
import type { McpServer } from "../deps.ts";
import { z } from "zod";
import { encodeInput, INPUT_ENCODINGS, OUTPUT_MODES } from "../http/encoding.ts";
import { sendRaw } from "../http/raw.ts";
import { presentBytes } from "../http/result.ts";
import { targetFromUrl } from "../http/url.ts";

export function registerRawHttpRequestTool(server: McpServer): void {
  server.registerTool(
    "raw_http_request",
    {
      title: "RAW HTTP 请求",
      description:
        "通过原始 TCP/TLS 套接字逐字节发送自定义 HTTP 报文，响应原样返回（不解压、不规范化）。可解析响应行与响应头，并把字节写入文件。",
      inputSchema: {
        raw: z.string().describe(
          '完整的原始请求报文，例如："GET / HTTP/1.1\\r\\nHost: example.com\\r\\nConnection: close\\r\\n\\r\\n"',
        ),
        rawEncoding: z.enum(INPUT_ENCODINGS).default("utf-8").describe(
          "如何把 raw 字符串转成字节：utf-8 / base64 / hex（后两者用于发送任意二进制）",
        ),
        normalizeLineEndings: z.boolean().default(true).describe(
          "仅在 rawEncoding=utf-8 时生效：把换行统一规范化为 CRLF(\\r\\n)。需要发送畸形换行时设为 false",
        ),
        url: z.string().optional().describe(
          "可选：从该 URL 推断 host/port/tls（会被下面的显式字段覆盖）",
        ),
        host: z.string().optional().describe("目标主机名（未提供 url 时必填）"),
        port: z.number().int().positive().optional().describe("目标端口（默认 tls?443:80）"),
        tls: z.boolean().optional().describe("是否使用 TLS（https 用 true）"),
        connectTimeoutMs: z.number().int().positive().default(10000).describe("连接超时（毫秒）"),
        readTimeoutMs: z.number().int().positive().default(30000).describe(
          "读取整个响应的总超时（毫秒）",
        ),
        maxBytes: z.number().int().positive().default(5_000_000).describe(
          "读取的最大字节数，超出截断",
        ),
        responseTarget: z.enum(["full", "body"]).default("full").describe(
          "呈现/写入「完整响应（含响应头）」还是「仅响应体」",
        ),
        parse: z.boolean().default(true).describe("是否解析响应行与响应头（便于阅读）"),
        outputMode: z.enum(OUTPUT_MODES).default("text").describe(
          "响应呈现：text / base64 / hex / hexdump / none",
        ),
        responseEncoding: z.string().default("utf-8").describe(
          "outputMode=text 时的字符集，如 utf-8、gbk、latin1",
        ),
        maxInlineBytes: z.number().int().positive().default(65536).describe(
          "内联呈现的最大字节数，超出截断",
        ),
        outputFile: z.string().optional().describe(
          "若提供，把所选目标（full/body）的完整字节写入该文件",
        ),
      },
    },
    async (input) => {
      try {
        // 解析连接目标：url 提供默认值，显式字段优先。
        const fromUrl = input.url ? targetFromUrl(input.url) : undefined;
        const tls = input.tls ?? fromUrl?.tls ?? false;
        const host = input.host ?? fromUrl?.host;
        if (!host) {
          throw new Error("必须提供 host 或 url 之一");
        }
        const port = input.port ?? fromUrl?.port ?? (tls ? 443 : 80);

        // 构造要发送的字节。
        let rawStr = input.raw;
        if (input.rawEncoding === "utf-8" && input.normalizeLineEndings) {
          rawStr = rawStr.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
        }
        const payload = encodeInput(rawStr, input.rawEncoding);

        const resp = await sendRaw({
          host,
          port,
          tls,
          payload,
          serverName: host,
          connectTimeoutMs: input.connectTimeoutMs,
          readTimeoutMs: input.readTimeoutMs,
          maxBytes: input.maxBytes,
        });

        const full = resp.bytes;
        const split = findHeaderEnd(full);
        const bodyBytes = split ? full.subarray(split.bodyStart) : full;
        const parsed = input.parse && split
          ? parseHead(full.subarray(0, split.headEnd))
          : undefined;

        const targetBytes = input.responseTarget === "body" ? bodyBytes : full;
        const present = await presentBytes(targetBytes, {
          mode: input.outputMode,
          charset: input.responseEncoding,
          maxInlineBytes: input.maxInlineBytes,
          outputFile: input.outputFile,
        });

        const structured = {
          target: { host, port, tls },
          sentBytes: payload.length,
          responseBytes: full.length,
          truncated: resp.truncated,
          timedOut: resp.timedOut,
          elapsedMs: resp.elapsedMs,
          responseTarget: input.responseTarget,
          outputMode: input.outputMode,
          responseEncoding: present.effectiveEncoding,
          bodyTruncated: present.truncated,
          ...(parsed
            ? {
              statusLine: parsed.statusLine,
              protocol: parsed.protocol,
              statusCode: parsed.statusCode,
              statusText: parsed.statusText,
              headers: parsed.headers,
              headerCount: parsed.headerLines.length,
              bodyBytes: bodyBytes.length,
            }
            : {}),
          ...(present.body !== undefined ? { body: present.body } : {}),
          ...(present.note ? { note: present.note } : {}),
          ...(present.file ? { file: present.file } : {}),
        };

        return {
          content: [{ type: "text", text: renderSummary(structured, present, parsed) }],
          structuredContent: structured,
        };
      } catch (error) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: `RAW 请求失败：${error instanceof Error ? error.message : String(error)}`,
          }],
        };
      }
    },
  );
}

/** 定位响应头与响应体的分界（优先 CRLFCRLF，退而求其次 LFLF）。 */
function findHeaderEnd(bytes: Uint8Array): { headEnd: number; bodyStart: number } | null {
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10) {
      return { headEnd: i, bodyStart: i + 4 };
    }
  }
  for (let i = 0; i + 1 < bytes.length; i++) {
    if (bytes[i] === 10 && bytes[i + 1] === 10) {
      return { headEnd: i, bodyStart: i + 2 };
    }
  }
  return null;
}

interface ParsedHead {
  statusLine: string;
  protocol?: string;
  statusCode?: number;
  statusText?: string;
  headers: Record<string, string>;
  headerLines: string[];
}

/** 解析响应头部分（状态行 + 各响应头）。 */
function parseHead(headBytes: Uint8Array): ParsedHead {
  const text = new TextDecoder("utf-8").decode(headBytes);
  const lines = text.split(/\r\n|\n/);
  const statusLine = lines[0] ?? "";
  const m = statusLine.match(/^(HTTP\/[\d.]+)\s+(\d{3})\s*(.*)$/);

  const headers: Record<string, string> = {};
  const headerLines: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx > 0) {
      headerLines.push(line);
      const key = line.slice(0, idx).trim().toLowerCase();
      const value = line.slice(idx + 1).trim();
      headers[key] = headers[key] ? `${headers[key]}, ${value}` : value;
    }
  }

  return {
    statusLine,
    protocol: m?.[1],
    statusCode: m ? Number(m[2]) : undefined,
    statusText: m?.[3],
    headers,
    headerLines,
  };
}

/** 生成给人阅读的纯文本摘要。 */
function renderSummary(
  s: {
    target: { host: string; port: number; tls: boolean };
    sentBytes: number;
    responseBytes: number;
    truncated: boolean;
    timedOut: boolean;
    elapsedMs: number;
    responseTarget: string;
    responseEncoding: string;
    bodyTruncated: boolean;
  },
  present: {
    body?: string;
    file?: { path: string; bytesWritten: number; sha256: string };
    note?: string;
  },
  parsed: ParsedHead | undefined,
): string {
  const lines: string[] = [
    `${
      s.target.tls ? "TLS" : "TCP"
    } ${s.target.host}:${s.target.port}  发送 ${s.sentBytes} 字节，收到 ${s.responseBytes} 字节(${s.elapsedMs}ms)`,
  ];
  if (parsed) lines.push(`状态行：${parsed.statusLine}`);
  if (s.timedOut) {
    lines.push("提示：读取在超时前未见连接关闭，返回的是部分响应（可加 `Connection: close`）。");
  }
  if (s.truncated) lines.push("提示：响应超过 maxBytes，已截断。");
  if (present.note) lines.push(`提示：${present.note}`);
  if (present.file) {
    lines.push(
      `已写入文件：${present.file.path}（${present.file.bytesWritten} 字节，sha256=${present.file.sha256}）`,
    );
  }

  let text = lines.join("\n");
  if (parsed && parsed.headerLines.length) {
    text += `\n\n--- 响应头(${parsed.headerLines.length}) ---\n${parsed.headerLines.join("\n")}`;
  }
  if (present.body !== undefined) {
    const label = s.responseTarget === "body" ? "响应体" : "完整响应";
    text += `\n\n--- ${label}（${s.responseEncoding}${
      s.bodyTruncated ? "，已截断" : ""
    }） ---\n${present.body}`;
  }
  return text;
}
