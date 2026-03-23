# 端到端流式模块调研索引（HLS闭环）

## 目标

本目录对应当前代码实现的模块化深度调研，范围为 `M3U8/TS -> 中间fMP4 -> 标准MP4`，并与仓库实际技术栈保持一致：

- Manifest 解析：`m3u8-parser`（当前实现）
- 媒体处理：`mediabunny@1.40.0`
- 解密范围：`AES-128`（本轮实现）
- 未实现但预留：`SAMPLE-AES`

## 分册清单

1. `01-manifest-parser-adapter.md`
2. `02-segment-planner.md`
3. `03-segment-fetcher.md`
4. `04-aes128-decryptor.md`
5. `05-media-merger.md`
6. `06-finalize-stage.md`
7. `07-output-sink.md`
8. `08-orchestrator.md`
9. `09-browser-save-sink.md`
10. `10-browser-handle-store.md`

## 严格约束

- 所有模块都要显式列出“无效方案规避清单”。
- 文档参数默认值必须和代码默认值一致。
- 任何“可能导致整文件驻留内存”的路径都必须在文档中标红并给出替代方案。
