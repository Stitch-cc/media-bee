# 10 BrowserHandleStore 深度调研

## 模块目标

- 持久化浏览器目录句柄，供后续任务自动复用。
- 不存储媒体数据，仅存储句柄引用。

## 设计选择

- 采用 IndexedDB 存储句柄（structured clone）。
- 提供最小 API：`load / persist / clear`。

## 有效方案

1. 独立 DB + object store，避免业务数据耦合。
2. 事务完成后关闭 DB 句柄，降低资源泄露风险。
3. 存储失败不影响主流程，可回退为重新选择目录。

## 无效方案规避

1. 将句柄放 localStorage（不可序列化句柄）。
2. 与媒体缓存共用同一 store（风险耦合）。
3. 失败即中断整个任务，不允许用户重新授权。

## 边界与限制

- 持久化有效性受浏览器权限策略影响，恢复后必须再次 `queryPermission`。
- 若运行环境不支持 IndexedDB，模块需抛出可诊断错误。

## 验证清单

- 首次保存后可读取。
- `forgetDirectory` 后读取为空。
- DB 升级时 store 自动创建，兼容历史空库。
