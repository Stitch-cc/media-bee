# Mediabunny 将 M3U8 分片合并为标准 MP4 的技术调研报告（流式传输首选版）

## 1. 报告目标

基于以下两类资料，形成一份可落地的“`M3U8/TS -> 标准 MP4`”流式处理方案：

1. `mediabunnyLLMs\`（Mediabunny 能力与约束）
2. `docs/research/hls-ts-to-mp4-technical-report.md`（HLS 协议与工程要点）

本报告定位为项目首选技术路线：优先降低内存峰值，同时优化用户体验（进度可见、可取消、可恢复）。

## 2. 执行摘要（结论先行）

1. **首选链路**：中间态采用 append-only 的流式 `fMP4`，任务末端收敛为标准 MP4。
2. **架构分层**：`playlist 控制层` 与 `Mediabunny 媒体处理层`必须解耦，避免把 HLS 语义错误带入封装层。
3. **内存优先策略**：大文件任务禁止 `BufferTarget`，优先 `ReadableStreamSource + StreamTarget/FilePathTarget + backpressure`。
4. **用户体验策略**：阶段化状态机 + 即时吞吐/ETA + 快速取消 + 断点恢复，降低长任务体感等待。
5. **能力边界**：当前 Mediabunny 文档未显示原生 `m3u8/EXT-X-*` 语义解析；playlist 解析与密钥策略必须由外层实现。

## 3. 资料与证据基线

### 3.1 HLS/TS->MP4 协议与工程基线（已有报告）

`docs/research/hls-ts-to-mp4-technical-report.md` 已给出：
- 流水线必须覆盖：playlist 语义、分片抓取、解密、TS 解复用、时间轴修复、码流归一化、MP4 封装与验收。
- 高风险点：`EXT-X-DISCONTINUITY`、`PTS/DTS`、参数集一致性、AES-128/SAMPLE-AES。

### 3.2 Mediabunny 能力基线（本地文档）

从 `mediabunnyLLMs\llms-full.txt` 与 `mediabunnyLLMs\mediabunny.d.ts.txt` 可确认：
- 支持 `.ts` 与 `.mp4` 容器读写。
- `Input`/`Output`/`Conversion` 是核心管线。
- `Mp4OutputFormat.fastStart` 支持 `false | in-memory | reserve | fragmented`。
- 包顺序与时间戳有硬约束：decode order 添加，timestamp 表示 presentation time。
- `StreamTarget` 支持 backpressure；多轨写入存在 packet buffering 风险。

对 `m3u8|HLS|EXT-X-|playlist` 的定点检索结果为 `NO_MATCH`，说明当前资料中未见 playlist 专用 API。

## 4. 能力映射：HLS 处理步骤 vs Mediabunny 覆盖度

| HLS 处理步骤 | 是否由 Mediabunny 直接覆盖 | 说明 |
|---|---|---|
| Master/Media Playlist 解析 | 否 | 未见 `m3u8`/`EXT-X-*` API；外层必须实现 |
| 变体流策略（码率/分辨率） | 否 | 控制平面决策 |
| Segment 下载重试/窗口冻结 | 部分 | `UrlSource` 有重试/并发/缓存，但偏向单媒体资源读取 |
| AES-128/SAMPLE-AES 处理 | 否（需前置） | 当前证据未显示内置 HLS DRM 一体化流程 |
| TS 读取/解复用输入 | 是 | 支持 `MPEG_TS` 输入格式 |
| 时间轴规整与顺序处理 | 是（需正确使用） | decode/presentation order 与负时间戳约束明确 |
| MP4 复用与输出策略 | 是 | `Mp4OutputFormat` + `fastStart` + 多种 Target |
| 输出背压与大文件写出 | 是 | `StreamTarget`/`FilePathTarget` + backpressure 模型 |

## 5. 流式传输首选架构（中间 fMP4，末端标准 MP4）

### 5.1 端到端流程

```text
[Playlist 控制层 - 外部实现]
  解析 m3u8 / EXT-X-* / 变体选择 / 分片计划 / 加密策略
                |
                v
[Segment 编排层 - 外部实现]
  拉取 TS 分片 -> 顺序校验 -> 可选解密 -> ReadableStream<Uint8Array>
                |
                v
[流式合并层 - Mediabunny]
  Input(source=ReadableStreamSource, formats=[MPEG_TS])
    -> Conversion(必要轨道规整)
    -> Output(Mp4OutputFormat{fastStart:'fragmented'}, StreamTarget/FilePathTarget)
                |
                v
[收敛层 - Mediabunny]
  Input(中间 fMP4) -> Output(标准 MP4)
                |
                v
[验收与观测层]
  标准 MP4 结构/时间轴/播放/性能/日志校验
```

### 5.2 为什么“中间 fMP4 + 末端 MP4”是首选

1. 中间处理阶段使用 append-only 路径，减少随机回写与峰值内存。
2. 大文件场景下，`fragmented` 相比 `in-memory fastStart` 更稳定。
3. 末端统一产出标准 MP4，兼顾播放器兼容性与用户交付期望。

### 5.3 模块职责（流式强化）

1. 控制层（外部）
- 处理 `EXT-X-MEDIA-SEQUENCE`、`EXT-X-DISCONTINUITY`、`EXT-X-KEY`。
- 冻结 live 任务窗口，保证同任务可复现。

2. Segment 编排层（外部）
- 维护有界缓冲队列，执行重试、缺片判定、取消传播。
- 产出增量 `ReadableStream`，不做整文件驻留。

3. Mediabunny 处理层
- 负责 TS->fMP4 流式合并、fMP4->MP4 收敛。
- 执行包顺序、时间戳和容器策略。

4. 验收层（外部）
- 同时做“媒体正确性”与“性能正确性”验收。

## 6. 关键实现决策（内存优先）

### 6.1 输入端与读取策略

1. `Input.formats`
- TS 主路径使用 `formats: [MPEG_TS]`。
- 仅在兼容扩展场景使用 `ALL_FORMATS`。

2. `source` 选择
- 边下载边处理：`ReadableStreamSource`。
- 单资源直读：`UrlSource`（配置 `requestInit/getRetryDelay/parallelism/maxCacheSize`）。
- 服务端落盘：`FilePathSource` / `FilePathTarget`。

### 6.2 流式配置契约（新增）

```ts
type StreamingProfile = {
  outputMode: 'fmp4-intermediate-mp4-final';
  fetch: {
    globalConcurrency: number;
    perTrackConcurrency: number;
    maxAttempts: number;
    baseBackoffMs: number;
    maxBackoffMs: number;
  };
  input: {
    source: 'ReadableStreamSource' | 'UrlSource';
    maxCacheSizeBytes: number;
    plannerWindowSegments: number;
  };
  output: {
    target: 'StreamTarget' | 'FilePathTarget';
    chunked: boolean;
    chunkSizeBytes: number;
    fastStart: 'fragmented';
    minimumFragmentDurationSec: number;
  };
};

type MemoryBudgetPolicy = {
  softLimitMB: number;
  hardLimitMB: number;
  actionsOnSoftLimit: Array<'reduceConcurrency' | 'reduceWindow' | 'increaseChunkInterval'>;
  actionsOnHardLimit: Array<'pauseFetch' | 'flushAndDrain' | 'abortTask'>;
};

type FinalizePlan = {
  enabled: true;
  intermediateFormat: 'fmp4';
  finalFormat: 'mp4';
  finalFastStart: false | 'reserve' | 'in-memory';
  fallbackWhenFinalizeFails: 'keep_fmp4_with_notice' | 'abort';
};
```

### 6.3 输出与内存决策

1. 输出目标
- 小文件（建议 < 100MB）：`BufferTarget` 可选。
- 中大文件：`StreamTarget` 或 `FilePathTarget`。

2. `fastStart` 选择
- 中间态固定 `fragmented`。
- 末端标准 MP4 默认 `fastStart: false`（最低内存）；需要 web 首开优化时再评估 `reserve` 或 `in-memory`。

3. packet buffering 风险控制
- 多轨数据按时间片交错喂入，避免单轨长时间领先。
- 禁止“先写完全部视频再写音频”的长任务路径。

### 6.4 用户体验状态机（新增）

```ts
type StreamStageEvent = {
  requestId: string;
  stage:
    | 'manifest_parsing'
    | 'segment_planning'
    | 'segment_fetching'
    | 'stream_merging'
    | 'finalizing_mp4'
    | 'validating'
    | 'completed'
    | 'failed'
    | 'cancelled';
  progress: number;
  throughputMbps?: number;
  etaSec?: number;
  retryCount?: number;
  canCancel: boolean;
};
```

要求：
- 首次状态事件在任务启动后 500ms 内发出。
- 任务可取消，取消信号必须向 fetch、merge、write 全链路传播。
- 失败反馈必须包含“可重试/不可重试”分类与建议动作。

## 7. 观测指标与验收基线（新增）

### 7.1 关键 SLI/SLO（建议基线）

| 指标 | 小文件（<=500MB） | 中文件（500MB~2GB） | 大文件（>2GB） |
|---|---|---|---|
| 峰值内存 | <= 220MB | <= 320MB | <= 450MB |
| 稳态内存波动 | <= 基线 +20% | <= 基线 +25% | <= 基线 +30% |
| 取消响应时延 p95 | <= 1.0s | <= 1.5s | <= 2.0s |
| 恢复成功率 | >= 99% | >= 97% | >= 95% |
| 任务成功率 | >= 99% | >= 98% | >= 96% |
| 吞吐抖动（p95/p50） | <= 2.0 | <= 2.2 | <= 2.5 |

### 7.2 最小观测字段

- `requestId`、任务阶段、segment 区间、并发度、重试次数。
- 中间 fMP4 写入字节、最终 MP4 写入字节、平均吞吐。
- 峰值内存、软/硬阈值触发次数与降级动作。
- 取消/失败原因分类（`RETRYABLE/NON_RETRYABLE/CANCELLED`）。

## 8. 标准 MP4 验收定义（沿用并强化）

1. 容器正确
- `ftyp/moov/mdat` 可解析，轨道元信息完整。

2. 时间轴正确
- 主视频轨时间戳单调，A/V 时长差在阈值内。

3. 播放正确
- 随机 seek 不出现系统性黑屏、爆音、显著音画漂移。

4. 性能正确
- 达到第 7 章基线指标，且无长时内存持续上升趋势。

5. 可恢复正确
- 人工注入网络抖动和取消后，任务可恢复并产出可播放文件。

## 9. 扩展故障矩阵（流式场景）

| 现象 | 优先排查层 | 常见根因 | 处理建议 |
|---|---|---|---|
| 合并失败且无明确报错 | 控制层 | playlist 语义未落地（断点/密钥范围） | 输出结构化 segment plan，再进入合并层 |
| 输出中段花屏 | 媒体处理层 | 包顺序/参数集不一致 | 校验 decode order、codec 描述与关键帧边界 |
| 音画逐步漂移 | 编排层+处理层 | discontinuity 未建锚 + 时间轴规整不足 | 断点分段处理后再收敛 |
| 内存持续爬升 | 处理层 | packet buffering + 非交错喂入 | 降并发、缩窗口、交错写入 |
| 写出文件损坏 | 输出层 | 忽略 `StreamTargetChunk.position` 回写语义 | 按 position 写入，勿盲目拼接 chunk |
| 取消后仍有网络流量 | 编排层 | abort 信号未传播到上游 | 统一 AbortSignal 注入全链路 |
| 恢复后重复片段 | 编排层 | checkpoint 粒度过粗 | 以 segment 序号和 hash 建立幂等恢复点 |
| 浏览器端失败率高 | 输入层 | CORS/重试参数不当 | 调整 `requestInit`、退避和并发上限 |

## 10. 实现清单（流式优先任务包）

1. `PlaylistResolver`（外部）
- 输入：m3u8 URL/文本。
- 输出：标准化 segment 清单（含 discontinuity、key 区间、timeline）。

2. `SegmentAssembler`（外部）
- 输入：segment 清单 + `StreamingProfile.fetch`。
- 输出：有界 `ReadableStream<Uint8Array>` + checkpoint。

3. `MediabunnyMuxPipeline`（Mediabunny）
- 输入：TS 流 + `StreamingProfile.output`。
- 输出：中间 fMP4（流式）与末端标准 MP4（收敛后）。

4. `MemoryGuard`（外部）
- 输入：运行时内存指标 + `MemoryBudgetPolicy`。
- 输出：降并发/缩窗口/暂停拉取/中止任务动作。

5. `OutputValidator`（外部）
- 输入：最终 MP4 + 流式运行日志。
- 输出：媒体正确性 + 性能正确性 + 可恢复性验收报告。

## 11. 能力边界与风险声明

1. Playlist 语义不内建
- 当前资料未体现专用 m3u8 解析器；`EXT-X-*` 逻辑需外层实现。

2. DRM 非开箱即用
- 未见 Mediabunny 文档中的 HLS DRM 一体化能力说明；受保护内容需外部授权与解密前置。

3. 编码能力依赖运行环境
- WebCodecs 可用性随浏览器变化；必须做运行时探测与策略降级。

4. live 一致性风险
- 不冻结窗口会导致同任务多次执行结果不一致。

## 12. 证据索引（本地文档定位）

### 12.1 Mediabunny
- `mediabunnyLLMs/llms-full.txt:1306`（pipelined design + automatic backpressure）
- `mediabunnyLLMs/llms-full.txt:2028-2036`（背压从输出链路向上游传播）
- `mediabunnyLLMs/llms-full.txt:2671-2673`（append-only 写入语义）
- `mediabunnyLLMs/llms-full.txt:2675-2724`（MP4 fastStart 选项与 fragmented）
- `mediabunnyLLMs/llms-full.txt:2720`（fragmented 选项的 packet buffering 提示）
- `mediabunnyLLMs/llms-full.txt:4945-4956`（ReadableStreamSource 增量输入）
- `mediabunnyLLMs/llms-full.txt:5749-5755`（BufferTarget 与 StreamTarget 选择）
- `mediabunnyLLMs/llms-full.txt:5775-5780`（chunk.position 语义与 append-only 条件）
- `mediabunnyLLMs/llms-full.txt:5794-5810`（StreamTarget backpressure）
- `mediabunnyLLMs/llms-full.txt:5901-5907`（packet buffering 与交错写入建议）
- `mediabunnyLLMs/mediabunny.d.ts.txt:1268-1271`（decode order + presentation timestamp）
- `mediabunnyLLMs/mediabunny.d.ts.txt:1748-1758`（fastStart 类型定义）
- `mediabunnyLLMs/mediabunny.d.ts.txt:2169-2182`（`MPEG_TS` input format）
- `mediabunnyLLMs/mediabunny.d.ts.txt:2835-2856`（`UrlSource` 请求行为）

### 12.2 HLS 基线报告
- `docs/research/hls-ts-to-mp4-technical-report.md:32-35`（端到端流水线）
- `docs/research/hls-ts-to-mp4-technical-report.md:81-98`（TS 解复用与时间轴修复）
- `docs/research/hls-ts-to-mp4-technical-report.md:100-118`（码流归一化与 MP4 复用）
- `docs/research/hls-ts-to-mp4-technical-report.md:173-181`（故障矩阵）

## 13. 模块化落地映射（2026-03-24）

### 13.1 代码实现映射

- `core/streaming/manifest-adapter.ts`：manifest 适配层（HLS专用）。
- `core/streaming/segment-planner.ts`：segment 计划与 checkpoint。
- `core/streaming/segment-fetcher.ts`：并发预取 + 顺序输出 + 退避重试。
- `core/streaming/decryptor.ts`：AES-128 解密（SAMPLE-AES 明确不支持）。
- `core/streaming/media-merger.ts`：TS -> 中间 fMP4（Mediabunny）。
- `core/streaming/finalize-stage.ts`：fMP4 -> 标准 MP4 收敛。
- `core/streaming/output-sink.ts`：chunk.position 语义落盘与中间存储。
- `core/streaming/browser-save-sink.ts`：浏览器保存策略（Chromium 持久化目录句柄 + 流式写入）。
- `core/streaming/browser-handle-store.ts`：目录句柄持久化存储（IndexedDB）。
- `core/streaming/memory-guard.ts`：内存预算策略判定。
- `core/streaming/orchestrator.ts`：阶段编排、事件、错误分类。

### 13.2 分模块深度调研映射

- 索引：`docs/research/streaming-modules/README.md`
- 分册：`01`~`10` 与上述代码模块一一对应。




