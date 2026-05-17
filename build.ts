/**
 * 打包脚本:把 Deno 源码打成一个「自包含单文件」,供 Node.js 直接运行。
 *
 * 使用 esbuild + esbuild-deno-loader:后者让 esbuild 能解析 deno.json 里的 import map、
 * npm: 与 jsr: 说明符,从而把 MCP SDK、zod 等依赖一并内联进产物;node:* 内置模块保持外部
 * (由 Node 运行时提供)。运行时相关分支由 src/runtime.ts 在运行时判定,Deno 分支不会在 Node 上执行。
 *
 * 运行:deno task build
 * 产物:dist/main.js(带 #!/usr/bin/env node,可直接 `node dist/main.js` 执行)
 */
import * as esbuild from "esbuild";
import { denoPlugins } from "@luca/esbuild-deno-loader";

const here = (rel: string) => new URL(rel, import.meta.url).pathname;

const result = await esbuild.build({
  // 加载器自带的 esbuild 类型与本项目引入的 esbuild 类型版本不同,做一次类型断言。
  plugins: denoPlugins({ configPath: here("./deno.json") }) as esbuild.Plugin[],
  entryPoints: [here("./main.ts")],
  outfile: here("./dist/main.js"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  banner: { js: "#!/usr/bin/env node" },
  legalComments: "none",
  logLevel: "info",
});

await esbuild.stop();

for (const w of result.warnings) {
  console.error("⚠", w.text);
}
console.error(`已生成 dist/main.js(警告 ${result.warnings.length} 条)`);
