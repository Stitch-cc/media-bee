# 03 SegmentFetcher 深度调研

## 模块目标

- 按计划拉取 segment，支持并发预取、顺序输出、重试退避、可取消。
- 通过流式输出降低峰值内存。

## 与 Mediabunny 的衔接点

- 下游 `ReadableStreamSource` 依赖有序字节流。
- Fetcher 需要在并发与顺序之间做折中：并发拉取、顺序出流。

## 有效方案

1. 预取窗口并发：`inFlight <= concurrency`。
2. 按索引顺序 emit，禁止乱序推流。
3. retry policy：指数退避，状态码驱动重试。
4. 透传 checkpoint 事件，支持上层恢复点持久化。

## 无效方案规避

1. 先全部拉完再统一输出（违背流式、占内存）。
2. 对 4xx 非幂等错误无限重试。
3. Range 片段不带 `Range` 头。

## 参数与边界

- 默认：`concurrency=6`，`maxAttempts=5`，`backoff=500~8000ms`。
- byte-range 通过请求头 `Range: bytes=start-end`。

## 失败模式与诊断

- `FETCH_FAILED`：HTTP 错误、空片段、重试耗尽。
- `TASK_CANCELLED`：中断信号触发。
- 日志必须含 `jobId/url/attempt/status`。

## 验证清单

- 网络抖动下重试行为可观察。
- 取消后拉取能在短时间内停止。
- 输出顺序与计划顺序完全一致。
