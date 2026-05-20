# Ariake MCP —— 自定义网络请求服务器

一个基于 [Deno](https://deno.com/) 与 TypeScript 编写的 **MCP(Model Context
Protocol)服务器**，让客户端/模型能够发送高度自定义的网络请求。源码用 Deno
开发，亦可一键打包成**自包含单文件**，在 **Node.js(≥ 20)** 上零依赖运行。

## 能力一览

- **任意 HTTP 方法**：GET / POST / PUT / DELETE / OPTIONS / PATCH / HEAD …
- **完全自定义请求头**：User-Agent、Accept-Encoding、Authorization 等任意头；自定义查询参数。
- **请求体多种编码**：`utf-8` / `base64` / `hex`（后两者可携带任意二进制）。
- **RAW HTTP 请求**：通过原始 TCP / TLS
  套接字逐字节发送你手写的报文，响应原样返回（不解压、不规范化），可构造 fetch
  禁止的请求头或畸形请求。
- **自定义返回呈现**：`text`（按字符集解码）/ `base64` / `hex` / `hexdump`（格式化十六进制转储）/
  `none`。
- **字节落盘**：把响应的完整原始字节写入文件，并给出 `sha256` 校验。

## 环境要求

- 开发：[Deno](https://docs.deno.com/runtime/getting_started/installation/) ≥ 2.5（在 2.7 上验证）
- 运行打包产物：**Node.js ≥ 20**（或继续用 Deno）

## 目录结构

```
Ariake/
├── deno.json              # 依赖映射、任务、编译/格式化/lint 配置
├── deno.lock              # 依赖锁文件
├── package.json           # npm 包配置(name/bin/exports/files…)
├── build.ts               # 打包脚本(esbuild + deno 加载器 → dist/main.js)
├── dist/main.js           # 打包产物:自包含单文件,Node 可直接运行(构建后生成)
├── main.ts                # 入口:创建服务器并连接 stdio 传输层
├── src/
│   ├── deps.ts            # MCP SDK 依赖统一入口(集中处理 Deno 类型解析)
│   ├── runtime.ts         # 跨运行时适配层(Deno ↔ Node:套接字/写文件/退出)
│   ├── config.ts          # 服务器元信息(名称、版本)
│   ├── server.ts          # 装配 McpServer
│   ├── http/              # 网络请求的底层实现
│   │   ├── encoding.ts    #   字节↔文本/base64/hex/hexdump、字符集解码、sha256
│   │   ├── raw.ts         #   原始 TCP/TLS 套接字收发
│   │   ├── url.ts         #   从 URL 推断 host/port/tls
│   │   └── result.ts      #   写文件 + 渲染呈现
│   ├── tools/
│   │   ├── mod.ts
│   │   ├── http_request.ts      # 工具:基于 fetch 的自定义 HTTP 请求
│   │   └── raw_http_request.ts  # 工具:RAW HTTP 报文收发
│   ├── resources/
│   │   ├── mod.ts
│   │   ├── info.ts        # 资源 ariake://info:服务器信息
│   │   └── encodings.ts   # 资源 ariake://encodings:支持的编码/模式/字符集
│   └── prompts/
│       ├── mod.ts
│       └── compose_request.ts   # 提示词:起草 RAW HTTP 请求
├── .gitignore
└── README.md
```

## 快速开始

```bash
deno task start     # 启动(stdio,等待客户端连接)
deno task dev       # 热重载开发
deno task inspect   # 用 MCP Inspector 可视化调试
deno task check     # 类型检查
deno task fmt       # 格式化
deno task lint      # 静态检查
```

> 默认权限为 `--allow-env --allow-net --allow-write`（见下方「权限说明」）。

## 工具

### `http_request` —— 基于 fetch 的 HTTP(S) 请求

| 参数               | 类型   | 默认     | 说明                                   |
| ------------------ | ------ | -------- | -------------------------------------- |
| `url`              | string | —        | 目标 URL(http/https)，必填             |
| `method`           | string | `GET`    | 任意方法，大小写不敏感                 |
| `headers`          | object | —        | 自定义请求头（UA、Accept-Encoding 等） |
| `query`            | object | —        | 追加到 URL 的查询参数                  |
| `body`             | string | —        | 请求体（GET/HEAD 会忽略）              |
| `bodyEncoding`     | enum   | `utf-8`  | `utf-8`/`base64`/`hex`                 |
| `redirect`         | enum   | `follow` | `follow`/`manual`/`error`              |
| `timeoutMs`        | number | `30000`  | 整体超时                               |
| `outputMode`       | enum   | `text`   | `text`/`base64`/`hex`/`hexdump`/`none` |
| `responseEncoding` | string | `utf-8`  | text 模式的字符集                      |
| `maxInlineBytes`   | number | `65536`  | 内联呈现的最大字节，超出截断           |
| `outputFile`       | string | —        | 把响应完整字节写入该路径               |

示例（参数对象）：

```json
{
  "url": "https://httpbin.org/post",
  "method": "POST",
  "headers": { "User-Agent": "ariake-mcp/0.1", "Content-Type": "application/json" },
  "body": "{\"k\":\"v\"}",
  "outputMode": "text"
}
```

下载二进制并存盘（只看十六进制预览，不内联整段）：

```json
{
  "url": "https://example.com/a.png",
  "outputMode": "hexdump",
  "maxInlineBytes": 256,
  "outputFile": "/tmp/a.png"
}
```

> 说明：fetch 会按响应的 `Content-Encoding` 自动解压，并对少数请求头（如
> `Host`、`Content-Length`）有保留限制。若要「线缆上的原始字节」或完全控制每个头，请用
> `raw_http_request`。

### `raw_http_request` —— RAW HTTP 报文

| 参数                                                                | 类型   | 默认      | 说明                                           |
| ------------------------------------------------------------------- | ------ | --------- | ---------------------------------------------- |
| `raw`                                                               | string | —         | 完整原始报文（请求行+头+空行+体），必填        |
| `rawEncoding`                                                       | enum   | `utf-8`   | `utf-8`/`base64`/`hex`（后两者发送任意二进制） |
| `normalizeLineEndings`                                              | bool   | `true`    | 仅 utf-8 时：换行统一为 CRLF                   |
| `url`                                                               | string | —         | 可选：从中推断 host/port/tls                   |
| `host` / `port` / `tls`                                             | —      | —         | 显式指定连接目标（覆盖 url）                   |
| `connectTimeoutMs`                                                  | number | `10000`   | 连接超时                                       |
| `readTimeoutMs`                                                     | number | `30000`   | 读取整个响应的总超时                           |
| `maxBytes`                                                          | number | `5000000` | 读取上限，超出截断                             |
| `responseTarget`                                                    | enum   | `full`    | 呈现/写入「完整响应」还是「仅响应体」          |
| `parse`                                                             | bool   | `true`    | 解析响应行与响应头                             |
| `outputMode` / `responseEncoding` / `maxInlineBytes` / `outputFile` | —      | —         | 同上，控制响应呈现与落盘                       |

示例：

```json
{
  "url": "https://example.com",
  "raw": "GET / HTTP/1.1\r\nHost: example.com\r\nUser-Agent: ariake-raw\r\nConnection: close\r\n\r\n",
  "outputMode": "text"
}
```

> 提示：对 keep-alive 服务器请显式加 `Connection: close`，否则会一直读到 `readTimeoutMs` 超时。

## 资源与提示词

- 资源 `ariake://info`：服务器名称、版本与能力清单。
- 资源 `ariake://encodings`：列出可用的输入编码、输出模式、文本字符集（由运行时实际校验）。
- 提示词 `compose-raw-request`：根据自然语言描述起草一段 HTTP/1.1 原始报文。

## 接入 MCP 客户端

以 Claude Desktop 为例（把路径换成本项目**绝对路径**）：

```json
{
  "mcpServers": {
    "ariake": {
      "command": "deno",
      "args": ["run", "--allow-env", "--allow-net", "--allow-write", "/绝对路径/到/Ariake/main.ts"]
    }
  }
}
```

> 客户端通过管道通信，**Deno 无法在管道里弹出交互式授权**；缺少权限会直接抛出
> `PermissionDenied`，所以权限必须用命令行标志预先授予。

若已通过 npm 安装（见下文「安装与运行」），客户端直接用安装后的命令（本质是 node
调用打包好的单文件）：

```json
{
  "mcpServers": {
    "ariake": {
      "command": "npx",
      "args": ["-y", "ariake-mcp"]
    }
  }
}
```

> 全局安装过（`npm i -g ariake-mcp`）也可写成 `"command": "ariake-mcp"`，或显式用
> `"command": "node"` + `"args": ["<全局 node_modules>/ariake-mcp/dist/main.js"]`。Node
> 产物没有权限沙箱（网络/写文件不受标志限制），请自行评估暴露范围。

## 安装与运行（Node.js / npm）

已发布到 npm，包名 **`ariake-mcp`**。终端用户无需源码，通过 npm 安装后用 node
运行即可（包内是一个自包含单文件，MCP SDK 与 zod 已内联，零运行时依赖，要求 Node.js ≥ 20）：

```bash
# 1) 从 npm 安装（全局）
npm install -g ariake-mcp

# 2) 运行：安装后会提供 ariake-mcp 命令，其本质就是 node 调用打包好的单文件
ariake-mcp

# 显式用 node 调用也可：
node "$(npm root -g)/ariake-mcp/dist/main.js"

# 或免安装、用 npx 直接拉起：
npx -y ariake-mcp
```

运行后它通过 stdio 等待 MCP 客户端连接（直接在终端运行会“卡住”属正常，把它配进客户端即可）。

### 从源码构建或发布

源码用 Deno 开发；`deno task build` 用 esbuild + deno 加载器把 `main.ts` 连同依赖打成
`dist/main.js`（带 `#!/usr/bin/env node`）。跨运行时差异（套接字、写文件、退出）由 `src/runtime.ts`
在运行时判定。

```bash
deno task build     # 生成 dist/main.js
node dist/main.js   # 本地直接运行产物
npm publish         # 发布（prepublishOnly 会自动先 build）
```

`package.json` 已配置 `bin`（ariake-mcp）/ `exports` / `files`（仅发布 `dist` 与 `README.md`）/
`engines`（node ≥ 20）/ `publishConfig`。发布前改好 `version` 即可。

## 权限说明

| 标志            | 作用       | 为何需要                               |
| --------------- | ---------- | -------------------------------------- |
| `--allow-net`   | 网络访问   | fetch 与原始 TCP/TLS 连接              |
| `--allow-write` | 写文件     | `outputFile` 把字节写入磁盘            |
| `--allow-env`   | 读环境变量 | Node 兼容层与代理变量（HTTP_PROXY 等） |

**建议按域/路径收紧**，例如 `--allow-net=api.example.com`、`--allow-write=/tmp/ariake`，避免使用
`-A`。

## 安全提示

这是一个「能向任意地址发请求、并能把字节写到任意路径」的工具，请按使用场景控制其能力边界：

- **SSRF**：它能访问内网地址与云元数据端点（如 `169.254.169.254`）。如在受信环境暴露，务必用
  `--allow-net` 限定可达主机。
- **任意文件写入**：`outputFile` 可写到被授权的任意路径并覆盖同名文件。用 `--allow-write=<目录>`
  收紧。
- 这些能力是工具设计使然；沙箱权限标志是主要的纵深防护手段。

## 关于 `src/deps.ts`（Deno 专属说明）

业务代码引入 MCP SDK 一律从 `src/deps.ts`，**不要**直接写
`@modelcontextprotocol/sdk/...`。原因：该包用 `typesVersions` 暴露类型，而 Deno
不解析它，导致深层子路径出现「带 `.js` 能运行但类型为 any / 不带 `.js`
类型对但运行时找不到」的矛盾。`deps.ts` 用 `// @ts-types` 指令把两者拼合，集中维护。

## 重要约定

- **不要往 stdout 打印**：stdout 是 JSON-RPC 通道，日志一律用 `console.error()` 写到 stderr。
- **SDK 一律从 `src/deps.ts` 导入**。
- **zod 只从一个说明符导入**（全项目 `import { z } from "zod"`，本模板用 v4）。
- **工具 schema 用原始 zod shape**，不要用 `z.object(...)` 包裹。
- **连接后别退出**：`server.connect()` 之后不要 `Deno.exit()`。

## 打包为可执行文件（Deno 原生）

除了上面的 Node 单文件 bundle，也可用 Deno 直接编译成原生可执行二进制（无需运行时）：

```bash
deno task compile   # 产物 ./ariake-mcp,权限已内嵌
```
