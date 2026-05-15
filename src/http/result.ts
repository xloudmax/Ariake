/**
 * 把「响应字节」整理成最终呈现:可选地写入文件,并按所选模式渲染内联文本。
 * 供 http_request 与 raw_http_request 两个工具共用。
 */
import { type OutputMode, renderBody, sha256Hex } from "./encoding.ts";
import { writeFileBytes } from "../runtime.ts";

/** 写文件的结果信息。 */
export interface FileWriteInfo {
  path: string;
  bytesWritten: number;
  sha256: string;
}

/** 字节呈现结果。 */
export interface Presentation {
  body?: string;
  truncated: boolean;
  effectiveEncoding: string;
  note?: string;
  file?: FileWriteInfo;
}

/** 呈现选项。 */
export interface PresentOptions {
  mode: OutputMode;
  charset: string;
  maxInlineBytes: number;
  /** 若提供,则把完整原始字节写入该路径。 */
  outputFile?: string;
}

/**
 * 整理响应字节:
 * 1) 若指定 outputFile,先把「完整」字节写入文件,并计算 sha256;
 * 2) 再按 mode/charset 渲染用于内联展示的文本(可能因 maxInlineBytes 截断)。
 * 文件写入的是完整字节,内联展示的截断不影响文件内容。
 */
export async function presentBytes(
  bytes: Uint8Array,
  opts: PresentOptions,
): Promise<Presentation> {
  let file: FileWriteInfo | undefined;
  let writeError: string | undefined;
  if (opts.outputFile) {
    // 文件写入失败(目录不存在、无权限等)不应吞掉整个响应:记下原因并照常返回响应内容。
    try {
      await writeFileBytes(opts.outputFile, bytes);
      file = {
        path: opts.outputFile,
        bytesWritten: bytes.length,
        sha256: await sha256Hex(bytes),
      };
    } catch (err) {
      writeError = `文件写入失败(${opts.outputFile}):${
        err instanceof Error ? err.message : String(err)
      }`;
    }
  }

  const rendered = renderBody(bytes, opts.mode, opts.charset, opts.maxInlineBytes);
  const note = [rendered.note, writeError].filter(Boolean).join(";") || undefined;
  return {
    body: rendered.body,
    truncated: rendered.truncated,
    effectiveEncoding: rendered.effectiveEncoding,
    note,
    file,
  };
}
