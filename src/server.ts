/**
 * 创建并装配 McpServer 实例。
 *
 * 设计约定：把「工具 / 资源 / 提示词」三类能力分别拆到 src/tools、src/resources、
 * src/prompts 目录，每个目录的 mod.ts 暴露一个 registerXxx(server) 入口，在这里统一装配。
 * 新增一类示例时，只需在对应目录添加文件并在其 mod.ts 中登记即可，本文件通常无需改动。
 */
import { McpServer } from "./deps.ts";
import { SERVER_INFO } from "./config.ts";
import { registerTools } from "./tools/mod.ts";
import { registerResources } from "./resources/mod.ts";
import { registerPrompts } from "./prompts/mod.ts";

/**
 * 创建配置完毕的服务器实例。
 *
 * 服务器能力(tools / resources / prompts)会根据实际注册的内容自动推断并向客户端声明，
 * 无需手动预先声明 capabilities。注意：所有注册都应在 connect() 之前完成。
 */
export function createServer(): McpServer {
  const server = new McpServer(SERVER_INFO);

  registerTools(server);
  registerResources(server);
  registerPrompts(server);

  return server;
}
