# 消息契约模板

## 1. 基本信息

- `契约名称`：
- `版本`：
- `负责人`：
- `来源上下文`：`popup | content | background`
- `目标上下文`：`popup | content | background`

## 2. 请求信封

```json
{
  "type": "module.action.name",
  "requestId": "uuid",
  "timestamp": 0,
  "version": "1.0",
  "payload": {}
}
```

### 2.1 负载结构

- 字段：
- 类型：
- 必填：
- 校验规则：
- 默认值：

## 3. 响应信封

### 3.1 成功响应

```json
{
  "ok": true,
  "requestId": "uuid",
  "data": {}
}
```

### 3.2 失败响应

```json
{
  "ok": false,
  "requestId": "uuid",
  "error": {
    "code": "ERR_CODE",
    "message": "错误说明",
    "retryable": false,
    "details": {}
  }
}
```

## 4. 错误码定义

- `ERR_xxx`：
  - 含义：
  - 触发条件：
  - `retryable`：
  - 客户端动作：

## 5. 兼容性策略

- 新增字段是否向后兼容：
- 破坏性变更说明：
- 迁移计划：

## 6. 测试用例

- 正常路径：
- 参数校验失败：
- 超时/取消：
- 旧版本兼容：

## 7. 安全审查

- 是否涉及敏感数据：
- 是否新增 host/permissions：
- 日志脱敏策略：
