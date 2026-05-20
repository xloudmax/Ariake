/**
 * 服务器全局配置
 *
 * 单独抽出，既方便统一修改服务器元信息，也避免 server 与各注册模块之间产生循环依赖。
 */

/** 服务器元信息：名称会展示在客户端，版本用于协议握手。 */
export const SERVER_INFO = {
  name: "ariake",
  version: "0.1.0",
} as const;
