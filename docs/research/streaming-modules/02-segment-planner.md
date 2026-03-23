# 02 SegmentPlanner 深度调研

## 模块目标

- 将适配后的 segment 数据转换为严格有序的 `SegmentPlan`。
- 输出 checkpoint，用于恢复与进度追踪。

## 与 Mediabunny 的衔接点

- Mediabunny 读取 TS 时依赖稳定顺序和连续输入。
- Planner 的窗口策略决定内存与实时性平衡。

## 有效方案

1. 单轨优先（默认视频轨），避免当前迭代多轨 TS 拼接风险。
2. Live 场景应用 `plannerWindowSegments` 仅保留最新窗口。
3. `init + media` 统一排序，保证 init 先于 media。
4. 对每个 media job 生成 checkpoint。

## 无效方案规避

1. 全量 live 历史段纳入计划，导致任务不可收敛。
2. 多轨不加约束直接并发喂给 merger。
3. 只按 URL 字典序排序。

## 参数与边界

- `plannerWindowSegments` 默认 24。
- `allowMultiTrack` 当前仅保留 warning，不启用真实多轨拼接。

## 失败模式与诊断

- `EMPTY_SEGMENT_PLAN`：无 media job。
- `UNSUPPORTED_TRACK_LAYOUT`（后续可扩展）：多轨结构不满足前提。

## 验证清单

- VOD/Live 两类流都能输出非空计划。
- checkpoint 与 media job 一一对应。
- 同输入计划输出稳定且可复现。
