/**
 * 工具(Tools)注册入口。
 *
 * 工具是「模型可以调用以执行动作」的能力。新增工具时：
 *   1. 在本目录新建一个文件，导出 registerXxxTool(server) 函数；
 *   2. 在下方 import 并调用它即可。
 */
import type { McpServer } from "../deps.ts";
import { registerHttpRequestTool } from "./http_request.ts";
import { registerRawHttpRequestTool } from "./raw_http_request.ts";

/** 统一注册所有工具。 */
export function registerTools(server: McpServer): void {
  registerHttpRequestTool(server);
  registerRawHttpRequestTool(server);
}
