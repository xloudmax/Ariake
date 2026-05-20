/**
 * 提示词：compose-raw-request —— 根据自然语言描述，起草一段可直接喂给 raw_http_request 的原始报文。
 */
import type { McpServer } from "../deps.ts";
import { z } from "zod";

export function registerComposeRequestPrompt(server: McpServer): void {
  server.registerPrompt(
    "compose-raw-request",
    {
      title: "起草 RAW HTTP 请求",
      description:
        "根据需求描述，生成一段符合 HTTP/1.1 的原始请求报文（可配合 raw_http_request 工具发送）。",
      argsSchema: {
        description: z.string().describe("用自然语言描述你想发送的请求"),
        host: z.string().optional().describe("目标主机（可选，例如 example.com）"),
      },
    },
    ({ description, host }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "请根据下面的描述，起草一段符合 HTTP/1.1 的原始请求报文。要求：",
              "1. 行尾使用 CRLF(\\r\\n)，头部之后保留一个空行；",
              "2. 务必包含 Host 头" + (host ? `(Host: ${host})` : "") +
              "，并建议加上 `Connection: close`；",
              "3. 如有请求体，正确设置 Content-Length；",
              "4. 仅输出报文本身，放在代码块中，不要额外解释。",
              "",
              `需求描述：${description}`,
            ].join("\n"),
          },
        },
      ],
    }),
  );
}
