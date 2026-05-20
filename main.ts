/**
 * Ariake MCP 服务器 —— 程序入口
 *
 * 该服务器通过标准输入/输出(stdio)与 MCP 客户端（如 Claude Desktop）通信：
 * 客户端会把本程序作为子进程启动，并用 stdin/stdout 传输 JSON-RPC 消息。
 *
 * 可在 Deno 下直接运行(deno task start)，也可打包后在 Node.js 下运行(node dist/main.js)。
 */
import { StdioServerTransport } from "./src/deps.ts";
import { createServer } from "./src/server.ts";
import { exit } from "./src/runtime.ts";

async function main(): Promise<void> {
  const server = createServer();

  // stdio 传输层：从 stdin 读取请求，向 stdout 写回响应。
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // 重要约定：stdout 已被 JSON-RPC 协议占用，绝不能用 console.log() 往 stdout 打印，
  // 否则会破坏消息流导致客户端断开。所有日志/诊断信息只能写到 stderr。
  console.error("Ariake MCP 服务器已通过 stdio 启动");

  // 注意：连接成功后不要主动退出进程，让事件循环保持运行以持续服务管道。
}

main().catch((error) => {
  console.error("致命错误：", error);
  exit(1);
});
