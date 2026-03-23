# 04 AES-128 Decryptor 深度调研

## 模块目标

- 对 HLS `AES-128` segment 执行段级解密。
- 保持流式处理，不引入整文件解密缓存。

## 与 Mediabunny 的衔接点

- Mediabunny merger 期望输入明文 TS；加密段需在 merger 前解密。
- 解密错误必须在该层中止，避免向 merger 传入损坏数据。

## 有效方案

1. key URI 缓存（`keyUri -> CryptoKey`）减少重复请求。
2. IV 解析优先级：显式 IV > media sequence 推导。
3. 仅支持 `aes-128`，其它方法显式返回 `ENCRYPTION_METHOD_UNSUPPORTED`。
4. 使用 `crypto.subtle.decrypt(AES-CBC)`，密钥长度严格 16 字节。

## 无效方案规避

1. 将 `sample-aes` 当作 `aes-128` 处理。
2. 忽略 IV 推导规则，统一固定 IV。
3. 不校验块长度（AES-CBC 需 16 字节对齐）。

## 参数与边界

- key 拉取重试策略与 fetcher 一致。
- 当前不覆盖 DRM license/workflow，仅做 AES-128 明文恢复。

## 失败模式与诊断

- `DECRYPT_FAILED`：key 长度错误、IV 非法、解密失败。
- `ENCRYPTION_METHOD_UNSUPPORTED`：sample-aes/cenc/cbcs。

## 验证清单

- AES-128 流能稳定解密并进入 merger。
- 错误 key/iv 能准确报错并阻断流程。
- 非 AES-128 方法有明确诊断建议。
