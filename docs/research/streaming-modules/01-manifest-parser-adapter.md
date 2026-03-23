# 01 ManifestParserAdapter 深度调研

## 模块目标

- 将 `parse-manifest` 的图模型转换为“可执行流式管线输入”。
- 固定 HLS 语义到结构化字段：`mediaSequence/discontinuity/programDateTime/keyRef`。

## 与 Mediabunny 的衔接点

- Mediabunny 不解析 playlist 语义，必须在该模块完成控制平面语义提纯。
- 该模块输出的 segment 元数据是后续 `ReadableStreamSource` 顺序喂流的前置条件。

## 有效方案

1. 先解析后适配：`parseManifest()` 后构建 `AdaptedSegment[]`。
2. 明确选择一个 `rendition`，并过滤 subtitle。
3. 用 `segment->key` 边构建 `SegmentEncryptionContext`。
4. 将执行依赖 (`dependsOn`) 一并透传给 planner。

## 无效方案规避

1. 直接把 parser raw payload 传给 fetcher。
2. 不做 rendition 选择，盲目多轨并行拼接 TS。
3. 只保留 URL，不保留 key/discontinuity/time 元信息。

## 参数与边界

- `preferredRenditionId`：显式指定优先清晰度。
- 协议约束：当前 pipeline 仅允许 `hls`，`dash` 直接拒绝。

## 失败模式与诊断

- `INVALID_MANIFEST`：无可播放轨道。
- `UNSUPPORTED_PROTOCOL`：非 HLS。
- 诊断字段必须包含 `manifestUrl` 和 `renditionId`。

## 验证清单

- 同一个 manifest 多次适配输出顺序稳定。
- 包含 key/discontinuity 的样本流字段完整。
- 多轨情况下有显式 warning。
