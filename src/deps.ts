/**
 * MCP SDK 依赖统一入口(Deno 的 deps.ts 模式)。
 *
 * 为什么要把 SDK 的导入集中到这一个文件?
 * @modelcontextprotocol/sdk 通过 package.json 的 `typesVersions` 字段暴露类型声明,
 * 而 Deno 不解析 `typesVersions`。这导致它的深层子路径(server/mcp、server/stdio)出现一个矛盾:
 *   - 带 .js 后缀:运行时能解析到 .js 文件,但「类型」会退化为 any;
 *   - 不带 .js 后缀:类型能正确解析,但「运行时」找不到模块。
 *
 * 解决办法:运行时用带 .js 的说明符,同时用 Deno 的 `// @ts-types` 指令把类型指向不带 .js
 * 的同名说明符(其 `*.d.ts` 通配映射能被正确解析)。把这处「运行时 / 类型」分离集中在本文件,
 * 其余代码一律从 "./deps.ts" 导入 SDK,既保证类型完整又能正常运行。
 *
 * 升级 SDK 大版本时,只需检查并维护这一个文件即可。
 */

// @ts-types="@modelcontextprotocol/sdk/server/mcp"
export { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";

// @ts-types="@modelcontextprotocol/sdk/server/stdio"
export { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
