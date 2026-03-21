# media-bee

基于浏览器插件的低内存流式媒体处理项目：

`MPD/M3U8 解析 -> 分片拉取 -> 流式合并 -> 可选流式解密 -> 流式输出`

## 项目定位

- 清单解析：`dasha`
- 流式合并/封装：`mediabunny`
- 可选 MP4 流式解密：`shifro`
- 核心目标：全链路保持流式处理，避免整文件驻留内存。

## 核心架构

1. `ManifestParser`：将 MPD/M3U8 解析为统一清单模型。
2. `SegmentPlanner`：生成轨道与分片执行计划。
3. `SegmentFetcher`：按超时/重试/并发策略拉取分片。
4. `MediaMerger`：以流式方式执行合并与封装。
5. `Decryptor`：按需执行流式解密。
6. `OutputSink`：根据浏览器能力选择输出路径。

## 浏览器兼容性

| 浏览器 | 能力等级 | 输出路径 |
| --- | --- | --- |
| Chrome / Edge（Chromium） | 全功能 | File System Access 目录授权 + 流式写出 |
| Firefox | 降级模式 | 保留处理流水线，最终通过 downloads 回退输出 |

说明：

- Firefox 当前不具备与 Chromium File System Access（`showDirectoryPicker`）等价的目录流式直写能力。
- 产品交互与文案必须明确该能力差异，避免误导用户。

## 模块边界规则

- 每个功能必须独立封装为模块。
- `background/content/popup` 仅做编排，不承载核心媒体逻辑。
- 跨模块访问仅允许通过模块公开 API。
- 大数据路径必须使用流式接口作为模块边界。

## 依赖与许可证基线（2026-03-21）

- `dasha@3.1.9` - MIT
- `mediabunny@1.40.0` - MPL-2.0
- `shifro@0.2.0` - AGPL-3.0

AGPL 说明：

- 由于使用 `shifro`（AGPL-3.0），分发构建时需要满足 AGPL 义务（源码可得、许可证声明、相关合规流程）。
- 仓库必须维护清晰的第三方许可证清单，并提供对应源码获取说明。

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
