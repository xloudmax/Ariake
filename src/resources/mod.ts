/**
 * 资源(Resources)注册入口。
 *
 * 资源是「可供客户端按 URI 读取的只读数据」(类似 GET 语义)。新增资源时:
 *   1. 在本目录新建一个文件,导出 registerXxxResource(server) 函数;
 *   2. 在下方 import 并调用它即可。
 */
import type { McpServer } from "../deps.ts";
import { registerInfoResource } from "./info.ts";
import { registerEncodingsResource } from "./encodings.ts";

/** 统一注册所有资源。 */
export function registerResources(server: McpServer): void {
  registerInfoResource(server);
  registerEncodingsResource(server);
}
