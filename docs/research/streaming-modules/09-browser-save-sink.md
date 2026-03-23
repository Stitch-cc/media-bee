# 09 BrowserSaveSink 深度调研

## 模块目标

- 为测试页和后续业务页提供统一浏览器保存策略接口。
- 首版聚焦 Chromium：持久化目录句柄 + 流式写入。

## 与 Mediabunny 的衔接点

- 直接消费 `StreamTargetChunk`（含 `position`），可作为 `StreamTarget` 下游。
- 避免把中间产物回退到整文件内存再保存。

## 有效方案

1. `createBrowserSaveSink()` 统一入口，内部按平台策略分流。
2. Chromium 路径：`showDirectoryPicker` + `createWritable` + position 回写。
3. 对外暴露：`ensureDirectory / createTaskWriter / getStatus / forgetDirectory`。
4. 文件名工厂可注入，默认基于 `requestId` 生成 `.mp4`。

## 无效方案规避

1. 仅暴露 Chromium 专有 API，让上层自行分支。
2. 忽略权限状态，直接写文件。
3. 写入时丢弃 `position` 语义。

## 参数与边界

- 首版平台策略：Chromium 支持，Firefox 标记 TODO，返回 `unsupported`。
- 错误统一归类 `OUTPUT_FAILED`，并在 details 中标注权限/平台原因。

## 失败模式与诊断

- `directory_permission_denied`
- `directory_handle_missing`
- `unsupported_platform`

## 验证清单

- 可选择目录并复用持久化句柄。
- 关闭测试页后再次打开仍可恢复状态。
- 写入结果文件可在目录中直接看到。
