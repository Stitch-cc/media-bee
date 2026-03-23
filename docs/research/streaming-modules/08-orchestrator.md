# 08 Orchestrator 深度调研

## 模块目标

- 将各模块串联为可取消、可观测、可诊断的端到端流式任务。

## 与 Mediabunny 的衔接点

- orchestrator 不直接处理编码细节，负责阶段编排与事件发布：
  - `manifest_parsing`
  - `segment_planning`
  - `segment_fetching`
  - `stream_merging`
  - `finalizing_mp4`
  - `validating`

## 有效方案

1. 统一 `requestId`，贯穿日志与事件。
2. 全链路传递 `AbortSignal`，保证取消立即生效。
3. 以 `PipelineError` 做标准错误分类。
4. 输出阶段进度、吞吐、重试计数，支持 UI 实时反馈。

## 无效方案规避

1. 各模块各自管理取消信号，缺失统一中断。
2. 捕获异常后吞掉原始分类信息。
3. 只记录“失败”，不记录模块定位和可恢复建议。

## 参数与边界

- 默认中间 store 为内存实现，仅作开发基线。
- 生产建议注入外部 store 与目标输出，以实现低内存长任务。

## 失败模式与诊断

- `failed` 事件必须携带 `code/module/classification`。
- `cancelled` 事件和 `failed` 分开统计，避免误判稳定性。

## 验证清单

- 全流程 happy path 可走通并返回标准结果。
- 任意阶段取消都能正确落到 `cancelled`。
- 失败事件能够定位具体模块与错误分类。
