# 05 MediaMerger 深度调研

## 模块目标

- 将明文 TS 流合并为中间态 fMP4。
- 确保 append-only 输出和背压传播。

## 与 Mediabunny 的衔接点

- 输入：`Input({ source: ReadableStreamSource, formats:[MPEG_TS] })`
- 输出：`Output({ format: Mp4OutputFormat({ fastStart:'fragmented' }), target: StreamTarget })`
- 执行：`Conversion.init(...).execute()`

## 有效方案

1. `fastStart:'fragmented'` 固定为中间态，降低内存峰值。
2. 使用 `StreamTarget` 让背压自动上行至编码/写出链路。
3. 任务取消时调用 `conversion.cancel()`。

## 无效方案规避

1. 大任务使用 `BufferTarget` 做中间态。
2. 忽视 `conversion.isValid` 直接执行。
3. 中断后不取消 conversion，导致后台继续占用资源。

## 参数与边界

- `minimumFragmentDurationSec` 默认 1。
- `chunked/chunkSize` 影响写频与延迟，需要按场景调优。

## 失败模式与诊断

- `MERGE_FAILED`：轨道不兼容、容器不可转换、中断处理异常。
- 诊断输出 `discardedTracks`，用于定位格式不匹配。

## 验证清单

- 合并阶段支持长时流式任务。
- 取消可及时停止 merge。
- 中间产物可被 finalize 阶段读取。
