/**
 * 提示词(Prompts)注册入口。
 *
 * 提示词是「可复用的对话模板」，客户端可让用户挑选并填入参数后发给模型。新增提示词时：
 *   1. 在本目录新建一个文件，导出 registerXxxPrompt(server) 函数；
 *   2. 在下方 import 并调用它即可。
 */
import type { McpServer } from "../deps.ts";
import { registerComposeRequestPrompt } from "./compose_request.ts";

/** 统一注册所有提示词。 */
export function registerPrompts(server: McpServer): void {
  registerComposeRequestPrompt(server);
}
