# 07 OutputSink 深度调研

## 模块目标

- 提供中间产物存储与输出写入抽象。
- 保证 `StreamTargetChunk.position` 语义不被破坏。

## 与 Mediabunny 的衔接点

- `StreamTarget` 会输出 `{ data, position }`。
- 不是 append-only 时，不能盲目按 arrival 拼接。

## 有效方案

1. `MemoryIntermediateStore`：用于开发/小文件验证。
2. `createFileSystemChunkWritable`：按 position 回写文件系统流。
3. `createAppendOnlyChunkWritable`：仅 append-only 模式使用并校验 position 连续性。

## 无效方案规避

1. 忽略 `position` 直接 `Uint8Array` 拼接。
2. 将 memory store 用于大文件生产任务。
3. 未校验 chunk type，混入非法写操作。

## 参数与边界

- Memory store 是兜底，不是生产首选。
- 生产环境建议外置可持久化 store，避免内存峰值风险。

## 失败模式与诊断

- `OUTPUT_FAILED`：位置错位、写入失败、chunk 类型非法。

## 验证清单

- append-only 校验可拦截乱序位置。
- 文件系统写入可得到完整可读文件。
- memory store `size` 与写入总量一致。
