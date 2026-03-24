# media-bee

基于浏览器插件的低内存流式媒体处理项目：

`MPD/M3U8 清单解析（m3u8-parser/mpd-parser） -> 分片拉取 -> 流式合并 -> 可选流式解密 -> 流式输出`

## 当前阶段（Phase 1）

- 已完成：基于 `m3u8-parser` / `mpd-parser` 的清单解析模块封装（URL 输入）
- 已完成：单文件测试页（`entrypoints/test.html`）
- 已完成：点击扩展 action 自动“已有则聚焦，无则新建”打开测试页

## 调试入口

1. 运行 `pnpm dev`
2. 在浏览器加载开发版本扩展
3. 点击扩展 action 图标，自动打开测试页
4. 输入 MPD/M3U8 URL 并执行解析

## 核心架构

1. `ManifestParser`：基于 `m3u8-parser` / `mpd-parser` 将 MPD/M3U8 解析为统一清单模型。
2. `SegmentPlanner`：生成轨道与分片执行计划。（待开发）
3. `SegmentFetcher`：按超时/重试/并发策略拉取分片。（待开发）
4. `MediaMerger`：以流式方式执行合并与封装。（待开发）
5. `Decryptor`：按需执行流式解密。（待开发）
6. `OutputSink`：根据浏览器能力选择输出路径。（待开发）

## 模块边界规则

- 每个功能必须独立封装为模块。
- `background/content` 仅做编排，不承载核心媒体逻辑。
- 测试页为临时调试入口，保持单文件高聚合，便于后续整页移除。
- 跨模块访问仅允许通过模块公开 API。
- 大数据路径必须使用流式接口作为模块边界。

## 浏览器兼容性

| 浏览器 | 能力等级 | 输出路径 |
| --- | --- | --- |
| Chrome / Edge（Chromium） | 全功能目标 | File System Access 目录授权 + 流式写出 |
| Firefox | 降级模式 | 保留处理流水线，最终通过 downloads 回退输出 |

说明：

- Firefox 当前不具备与 Chromium File System Access（`showDirectoryPicker`）等价的目录流式直写能力。
- 产品交互与文案必须明确该能力差异，避免误导用户。

## 依赖与许可证基线（2026-03-24）

- `m3u8-parser@7.2.0` - Apache-2.0
- `mpd-parser@1.3.1` - Apache-2.0
- `mediabunny@1.40.0` - MPL-2.0（后续阶段接入）
- `shifro@0.2.0` - AGPL-3.0（后续阶段接入）

注意：

- 当前清单解析栈已切换为 `m3u8-parser` / `mpd-parser`，浏览器端行为以测试页实际验证为准。
- 由于使用 `shifro`（AGPL-3.0），分发构建时需要满足 AGPL 义务（源码可得、许可证声明、相关合规流程）。

## 常用脚本

- `pnpm dev`
- `pnpm build`
- `pnpm zip`
- `pnpm compile`

## 开发规范入口

- 主规范：`docs/CODEX_PLUGIN_DEVELOPMENT_SPEC.md`
- 消息契约模板：`docs/templates/message-contract.template.md`
- PR 检查清单模板：`docs/templates/pr-checklist.template.md`
- 异常处理模板：`docs/templates/error-handling.template.md`
- 发布检查清单模板：`docs/templates/release-checklist.template.md`
