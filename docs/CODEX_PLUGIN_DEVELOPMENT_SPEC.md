# Codex 插件项目开发规范（流式媒体专项版）

## 1. 文档目标与适用范围

- 目标：为浏览器插件项目建立可执行的流式媒体处理规范，覆盖 `MPD/M3U8 解析 -> 分片拉取 -> 流式合并 -> 可选流式解密 -> 流式输出` 全链路。
- 适用范围：开发、评审、测试、发布、合规。
- 规范等级：
  - `MUST`：必须遵守，违反即拒绝合入。
  - `SHOULD`：应当遵守，偏离需在 PR 说明理由与替代方案。
  - `MUST NOT`：禁止行为。

## 2. 项目定位与依赖基线

### 2.1 项目定位

- 插件核心能力：解析 DASH/HLS 清单并进行低内存流式处理。
- 处理目标：在浏览器端尽量避免整文件内存驻留，保证大文件任务可持续执行。
- 模块原则：每个功能独立封装，模块边界清晰，可替换。

### 2.2 依赖基线（2026-03-21 调研）

- `dasha@3.1.9`：MIT，Streaming manifest parser（MPD/M3U8）。
- `mediabunny@1.40.0`：MPL-2.0，浏览器/Node 的媒体读写与流式 I/O。
- `shifro@0.2.0`：AGPL-3.0，浏览器端 MP4（CENC）解密。

## 3. 架构总览（强制流式）

### 3.1 标准流水线

所有下载任务 MUST 通过以下统一流水线执行：

1. `ManifestParser`（dasha）解析 MPD/M3U8。
2. `SegmentPlanner` 生成分片计划与密钥需求。
3. `SegmentFetcher` 按策略并发拉取分片流。
4. `MediaMerger`（mediabunny）执行流式合并/封装。
5. `Decryptor`（shifro，可选）在需要时执行流式解密。
6. `OutputSink` 负责落盘输出（Chromium 主路径 / Firefox 降级路径）。

### 3.2 内存与背压规则

- 任一模块 MUST NOT 将完整媒体文件读入内存。
- 模块间数据传递 MUST 使用 `ReadableStream` / `WritableStream` 或等价流式抽象。
- 分片缓冲 MUST 设置上限并支持背压传递。
- 任务取消时 MUST 能中断上游请求并释放流资源。

## 4. 模块化开发规范

### 4.1 目录与分层

推荐结构（可渐进演进）：

```text
entrypoints/
src/
  domain/
  application/
  infrastructure/
  contracts/
  shared/
```

### 4.2 模块职责（必须独立封装）

- `manifest` 模块：仅负责清单解析和标准模型输出。
- `segment` 模块：仅负责分片计划、并发抓取、重试、校验。
- `merge` 模块：仅负责媒体合并与容器处理。
- `decrypt` 模块：仅负责解密策略和密钥参数处理。
- `output` 模块：仅负责浏览器端输出与权限交互。
- `orchestrator` 模块：负责流水线编排，不承载具体媒体算法。

### 4.3 依赖方向

- `domain` MUST NOT 依赖 `application/infrastructure`。
- `application` MAY 依赖 `domain/contracts/shared`，MUST NOT 依赖 UI 组件。
- `entrypoints` MUST 仅做装配，MUST NOT 承担核心媒体逻辑。
- 模块内部实现 MUST NOT 被跨模块直接引用；仅能通过模块公开入口访问。

## 5. 公共接口与类型契约

以下接口为规范级公共契约，新增功能 MUST 对齐：

```ts
type ManifestModel = {
  protocol: 'dash' | 'hls';
  tracks: Array<{ id: string; kind: 'video' | 'audio' | 'text'; codec?: string }>;
  segments: Array<{ trackId: string; url: string; index: number; durationMs?: number }>;
  encryption?: {
    scheme: 'cenc' | 'cbcs' | 'unknown';
    keyIds?: string[];
  };
};

type StreamTaskOptions = {
  timeoutMs: number;
  retry: { maxAttempts: number; backoffMs: number };
  signal?: AbortSignal;
  concurrency: { global: number; perTrack: number };
};

type OutputTarget =
  | { kind: 'filesystem-access'; directoryHandle: FileSystemDirectoryHandle }
  | { kind: 'downloads-fallback'; filename: string };
```

消息通信统一采用：`RequestEnvelope` / `ResponseEnvelope` / `ErrorPayload`。

## 6. 异步与并发治理

- 远程请求 MUST 统一接入超时、重试、取消、并发上限。
- 仅幂等读操作允许自动重试；写入操作重试 MUST 保证无重复副作用。
- 任意任务 MUST 带 `requestId` 做链路跟踪。
- 出现 `429/5xx/网络抖动` 时 SHOULD 使用指数退避。
- 错误必须归类：`RETRYABLE` / `NON_RETRYABLE` / `CANCELLED`。

## 7. 浏览器兼容矩阵与输出策略

### 7.1 目标策略（已确认）

- Chromium（Chrome/Edge）：全功能路径。
- Firefox：降级路径。

### 7.2 Chromium 全功能路径

- 使用 File System Access API 获取目录权限。
- 通过 `FileSystemFileHandle.createWritable()` 执行流式写入。
- 用户授权动作 MUST 在明确的用户手势下触发。

### 7.3 Firefox 降级路径

- Firefox 不具备与 Chromium 等价的目录直写能力（无 `showDirectoryPicker` 等同能力）。
- Firefox 路径 MUST 保留：清单解析、分片处理、合并、可选解密。
- 最终输出采用 `downloads` 方案，不承诺“用户指定目录的持续流式直写”。
- 产品与 README MUST 明确该能力差异，避免误导。

## 8. 安全、权限与数据保护

- 权限申请 MUST 最小化，新增权限需在 PR 解释用途与风险。
- 外部输入（manifest、segment metadata、密钥参数）MUST 做校验。
- 日志 MUST NOT 输出密钥、token、cookie、用户隐私标识。
- 远程代码执行 MUST NOT 出现；仅允许受控数据输入。

## 9. 许可证与合规（Shifro AGPL-3.0）

### 9.1 合规原则

- 由于引入 `shifro (AGPL-3.0)`，项目分发时 MUST 满足 AGPL 义务。
- 使用或修改 AGPL 组件并分发时，MUST 提供对应源码获取路径与许可证声明。
- 若存在基于该组件的网络交互服务形态，MUST 评估并满足 AGPL 第 13 条相关义务。

### 9.2 工程要求

- 解密能力 MUST 独立模块化封装（可替换）。
- 发布产物 MUST 附带第三方许可证清单（含版本、许可证、仓库链接）。
- README MUST 明确 AGPL 组件使用范围与源码获取方式。

## 10. 质量门禁与发布要求

### 10.1 开发门禁

提交前 MUST 通过：

- TypeScript 类型检查。
- 静态检查（Lint）。
- 单元测试与关键流水线集成测试。
- 关键场景手工验证（长时任务、取消、失败恢复）。

### 10.2 测试场景（强制）

- 大文件场景：验证内存峰值未随文件总大小线性增长。
- 中断恢复：网络抖动、超时、取消后可恢复或可重试。
- 解密链路：开启/关闭解密两条路径都可运行。
- 兼容场景：Chromium 全功能可用，Firefox 降级行为符合说明。

### 10.3 发布与回滚

- 每次发布 MUST 有可回滚版本与发布说明。
- 发生高优先故障 MUST 在规定窗口完成回滚。
- 回滚后 MUST 产出复盘（触发条件、根因、修复、防再发）。

## 11. 文档同步要求

以下文档 MUST 与本规范保持一致：

- `README.md`（项目定位、能力边界、兼容矩阵、许可证）。
- `docs/templates/pr-checklist.template.md`（覆盖流式与许可证审查项）。
- `docs/templates/release-checklist.template.md`（覆盖合规发布项）。

## 12. 附录索引

- `docs/templates/message-contract.template.md`
- `docs/templates/pr-checklist.template.md`
- `docs/templates/error-handling.template.md`
- `docs/templates/release-checklist.template.md`
