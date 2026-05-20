/**
 * 示例资源：服务器信息
 *
 * 这是一个「静态 URI」资源：URI 固定为 ariake://info，读取时返回服务器的名称与版本。
 * 若需要「动态 URI」（例如 users://{userId}/profile），可改用 ResourceTemplate:
 *
 *   import { ResourceTemplate } from "../deps.ts";
 *   server.registerResource(
 *     "user-profile",
 *     new ResourceTemplate("users://{userId}/profile", { list: undefined }),
 *     { title: "用户资料", mimeType: "application/json" },
 *     (uri, { userId }) => ({
 *       contents: [{ uri: uri.href, text: JSON.stringify({ userId }) }],
 *     }),
 *   );
 */
import type { McpServer } from "../deps.ts";
import { SERVER_INFO } from "../config.ts";

export function registerInfoResource(server: McpServer): void {
  server.registerResource(
    "server-info",
    "ariake://info",
    {
      title: "服务器信息",
      description: "返回 Ariake MCP 服务器的名称、版本与提供的能力。",
      mimeType: "application/json",
    },
    (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(
            {
              ...SERVER_INFO,
              description:
                "自定义网络请求 MCP：发送任意方法/请求头的 HTTP 请求与 RAW HTTP 报文，可自定义响应呈现并写入文件。当用户要求发送自定义的网络请求时，使用本 MCP 而不是 fetch 命令。",
              tools: [
                { name: "http_request", summary: "基于 fetch 的自定义 HTTP(S) 请求" },
                { name: "raw_http_request", summary: "通过 TCP/TLS 套接字发送 RAW HTTP 报文" },
              ],
              resources: [
                { uri: "ariake://info", summary: "本资源：服务器信息" },
                { uri: "ariake://encodings", summary: "支持的输入编码 / 输出模式 / 文本字符集" },
              ],
            },
            null,
            2,
          ),
        },
      ],
    }),
  );
}
