# 06 FinalizeStage 深度调研

## 模块目标

- 将中间 fMP4 收敛为标准 MP4（交付产物）。
- 控制末端 fastStart 策略，优先内存稳定。

## 与 Mediabunny 的衔接点

- 输入格式固定 `MP4`（中间态本质为 ISOBMFF）。
- 输出格式 `Mp4OutputFormat`，默认 `fastStart:false`。

## 有效方案

1. 通过第二次 `Conversion` 收敛容器结构。
2. 默认 `finalFastStart=false`，需要 web 首开优化再切换到 `reserve/in-memory`。
3. 与 merge 一样支持取消联动。

## 无效方案规避

1. 把中间 fMP4 直接当最终产物（兼容风险高）。
2. 默认启用 `in-memory fastStart` 处理大文件。
3. finalize 阶段不做失败分类。

## 参数与边界

- `finalFastStart` 允许 `false | reserve | in-memory`。
- 不允许在 finalize 阶段再次输出 `fragmented`。

## 失败模式与诊断

- `FINALIZE_FAILED`：输入源不可读、轨道丢弃导致无效输出。

## 验证清单

- finalize 后文件可被主流播放器解析。
- MIME 类型可正确返回。
- 中断时资源可释放。
