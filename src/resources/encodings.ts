/**
 * 资源：支持的编码 —— 列出工具参数可用的取值，方便客户端/模型发现。
 *
 * - inputEncodings：请求体 / 原始请求的输入编码(bodyEncoding、rawEncoding)；
 * - outputModes：响应呈现方式(outputMode)；
 * - textCharsets：outputMode=text 时可用的字符集（经当前运行时实际校验后才列出）。
 */
import type { McpServer } from "../deps.ts";
import { INPUT_ENCODINGS, isSupportedCharset, OUTPUT_MODES } from "../http/encoding.ts";

/** 一组常见字符集候选（WHATWG 编码标签）；实际是否可用以运行时校验为准。 */
const CHARSET_CANDIDATES = [
  "utf-8",
  "utf-16le",
  "utf-16be",
  "latin1", // iso-8859-1
  "iso-8859-2",
  "iso-8859-5",
  "iso-8859-7",
  "iso-8859-15",
  "windows-1250",
  "windows-1251",
  "windows-1252",
  "windows-1254",
  "koi8-r",
  "gbk",
  "gb18030",
  "big5",
  "shift_jis",
  "euc-jp",
  "iso-2022-jp",
  "euc-kr",
];

export function registerEncodingsResource(server: McpServer): void {
  server.registerResource(
    "encodings",
    "ariake://encodings",
    {
      title: "支持的编码",
      description:
        "列出 http_request / raw_http_request 工具可用的输入编码、输出模式与文本字符集。",
      mimeType: "application/json",
    },
    (uri) => {
      const textCharsets = CHARSET_CANDIDATES.filter(isSupportedCharset);
      const payload = {
        inputEncodings: INPUT_ENCODINGS,
        outputModes: OUTPUT_MODES,
        textCharsets,
        notes: [
          "inputEncodings 用于 bodyEncoding / rawEncoding:base64、hex 可携带任意二进制。",
          "outputModes:text 按字符集解码；base64/hex/hexdump 为二进制表示；none 不内联响应体。",
          "textCharsets 由当前运行时的 TextDecoder 实际支持情况决定；未列出的标签会回退到 utf-8。",
        ],
      };
      return {
        contents: [
          { uri: uri.href, text: JSON.stringify(payload, null, 2) },
        ],
      };
    },
  );
}
