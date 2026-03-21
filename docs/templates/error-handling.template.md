# 异常处理模板

## 1. 场景描述

- `功能`：
- `上下文`：`background | content | popup`
- `操作`：

## 2. 失败模式分析

| 失败模式 | 分类 | 是否可重试 | 用户影响 | 检测方式 |
| --- | --- | --- | --- | --- |
| 示例：接口超时 | RETRYABLE | true | 操作延迟 | timeout metric |

## 3. 错误映射

| 内部错误 | 错误码 | 错误消息 | 处理动作 |
| --- | --- | --- | --- |
| TimeoutError | ERR_TIMEOUT | 请求超时 | 自动重试 + 用户提示 |

## 4. 执行策略

- `timeoutMs`：
- `retry.maxAttempts`：
- `retry.backoffMs`：
- `concurrencyKey`：
- `supportsAbortSignal`：`true | false`

## 5. 日志策略

- 是否记录 `requestId`：
- 日志等级：
- 脱敏字段：

## 6. 用户反馈策略

- 静默失败条件：
- 前台提示条件：
- 可操作引导（重试/检查权限/反馈）：

## 7. 验证清单

- [ ] 可复现失败路径。
- [ ] 错误码与契约一致。
- [ ] 重试不会产生重复副作用。
- [ ] 取消流程可中断并释放资源。
