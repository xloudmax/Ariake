/**
 * 字节与字符串之间的编解码工具。
 *
 * 全部用 Deno 与 Node.js 都内置的能力实现（btoa/atob、TextEncoder/TextDecoder、globalThis.crypto），
 * 不依赖任何外部包，便于打包成单文件后在两种运行时通用。
 */

/** 输入编码：决定如何把字符串（请求体 / 原始请求）转成字节。 */
export const INPUT_ENCODINGS = ["utf-8", "base64", "hex"] as const;
export type InputEncoding = (typeof INPUT_ENCODINGS)[number];

/** 把输入字符串按指定编码转成字节。base64 / hex 用于携带任意二进制数据。 */
export function encodeInput(input: string, encoding: InputEncoding): Uint8Array {
  switch (encoding) {
    case "base64":
      try {
        return base64ToBytes(input);
      } catch {
        throw new Error("无效的 base64 输入：只能包含 A-Z a-z 0-9 + / =，且填充正确");
      }
    case "hex":
      try {
        return hexToBytes(input);
      } catch {
        throw new Error("无效的 hex 输入：长度需为偶数，且只能包含 0-9 a-f");
      }
    case "utf-8":
      return new TextEncoder().encode(input);
  }
}

/** 输出模式：响应字节的呈现方式。none 表示不在结果里内联响应体（常配合写文件）。 */
export const OUTPUT_MODES = ["text", "base64", "hex", "hexdump", "none"] as const;
export type OutputMode = (typeof OUTPUT_MODES)[number];

/** 渲染结果。note 用于说明诸如「字符集回退」之类的提示。 */
export interface RenderedBody {
  /** 渲染后的字符串；mode 为 none 时为 undefined。 */
  body?: string;
  /** 是否因超过 maxBytes 而被截断。 */
  truncated: boolean;
  /** 实际生效的编码标签（text 模式下可能因不支持而回退）。 */
  effectiveEncoding: string;
  /** 附加提示（可选）。 */
  note?: string;
}

/**
 * 把响应字节按 mode 渲染成字符串。
 * - text：用 charset 指定的字符集解码（非法标签自动回退 utf-8 并在 note 中说明）。
 * - base64 / hex：二进制的文本表示。
 * - hexdump：带偏移与 ASCII 旁注的十六进制转储。
 * - none：不内联响应体。
 * maxBytes 仅截断「内联呈现」的部分，不影响写入文件的完整字节。
 */
export function renderBody(
  bytes: Uint8Array,
  mode: OutputMode,
  charset: string,
  maxBytes: number,
): RenderedBody {
  if (mode === "none") {
    return { truncated: false, effectiveEncoding: "none" };
  }
  const truncated = bytes.length > maxBytes;
  const view = truncated ? bytes.subarray(0, maxBytes) : bytes;

  switch (mode) {
    case "text": {
      const decoded = decodeText(view, charset);
      return {
        body: decoded.text,
        truncated,
        effectiveEncoding: decoded.effectiveCharset,
        note: decoded.fallback
          ? `不支持的字符集 "${charset}"，已回退到 utf-8。可读取 ariake://encodings 资源查看支持的字符集。`
          : undefined,
      };
    }
    case "base64":
      return { body: bytesToBase64(view), truncated, effectiveEncoding: "base64" };
    case "hex":
      return { body: bytesToHex(view), truncated, effectiveEncoding: "hex" };
    case "hexdump":
      return { body: hexdump(view), truncated, effectiveEncoding: "hexdump" };
  }
}

/** 解码结果：文本、实际字符集、是否发生回退。 */
export interface DecodeResult {
  text: string;
  effectiveCharset: string;
  fallback: boolean;
}

/**
 * 用指定字符集把字节解码为文本。
 * TextDecoder 默认非致命模式：非法字节序列会被替换为 U+FFFD，而非抛错。
 * 若字符集标签本身不被支持（构造时抛 RangeError），则回退到 utf-8。
 */
export function decodeText(bytes: Uint8Array, charset: string): DecodeResult {
  try {
    const text = new TextDecoder(charset).decode(bytes);
    return { text, effectiveCharset: charset.toLowerCase(), fallback: false };
  } catch {
    const text = new TextDecoder("utf-8").decode(bytes);
    return { text, effectiveCharset: "utf-8", fallback: true };
  }
}

/** 校验某个字符集标签是否被 TextDecoder 支持。 */
export function isSupportedCharset(charset: string): boolean {
  try {
    new TextDecoder(charset);
    return true;
  } catch {
    return false;
  }
}

// ---------------- 便携的 base64 / hex 实现 ----------------

const B64_CHUNK = 0x8000;

/** 字节 -> base64。 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += B64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + B64_CHUNK));
  }
  return btoa(binary);
}

/** base64 -> 字节（非法输入会抛错）。 */
export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/** 字节 -> 十六进制小写字符串。 */
export function bytesToHex(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, "0");
  }
  return s;
}

/** 十六进制字符串 -> 字节（容忍空白与大小写；非法输入会抛错）。 */
export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, "").toLowerCase();
  if (clean.length % 2 !== 0) {
    throw new Error("hex 长度必须为偶数");
  }
  if (!/^[0-9a-f]*$/.test(clean)) {
    throw new Error("hex 含非法字符");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

const PRINTABLE_MIN = 0x20;
const PRINTABLE_MAX = 0x7e;

/** 经典 hexdump：`偏移  16 字节十六进制(中间留空)  |ASCII|`。 */
export function hexdump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const slice = bytes.subarray(i, i + 16);
    const offset = i.toString(16).padStart(8, "0");

    const hexCells: string[] = [];
    let ascii = "";
    for (let j = 0; j < 16; j++) {
      if (j < slice.length) {
        const b = slice[j];
        hexCells.push(b.toString(16).padStart(2, "0"));
        ascii += b >= PRINTABLE_MIN && b <= PRINTABLE_MAX ? String.fromCharCode(b) : ".";
      } else {
        hexCells.push("  ");
        ascii += " ";
      }
    }
    const left = hexCells.slice(0, 8).join(" ");
    const right = hexCells.slice(8).join(" ");
    lines.push(`${offset}  ${left}  ${right}  |${ascii}|`);
  }
  return lines.join("\n");
}

/** 计算字节的 SHA-256 摘要（返回十六进制字符串）。 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Web 加密 API 要求 BufferSource（底层为 ArrayBuffer）；Uint8Array 的泛型默认含 SharedArrayBuffer，故断言。
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return bytesToHex(new Uint8Array(digest));
}

/** 把多个字节块拼接成一个连续的 Uint8Array。 */
export function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
