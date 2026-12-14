# 星梦智能助手 API 设计文档

| 项目 | 内容 |
| --- | --- |
| 文档版本 | V1.0 |
| 编写日期 | 2026-12-06 |
| API 前缀 | `/api` |
| 数据格式 | JSON |
| 鉴权方式 | HttpOnly 会话 Cookie |
| 关联文档 | `需求文档/`、`开发文档/项目总览.md`、`开发文档/数据库设计.md` |

## 1. 文档范围

本文档覆盖星梦智能助手本期全部前后端业务接口和必要支撑接口。

本期共有 16 个必需接口：

| 分类 | 方法 | 路径 | 接口名 | 登录 | CSRF |
| --- | --- | --- | --- | --- | --- |
| 公共 | GET | `/api/csrf` | 获取 CSRF token | 否 | 否 |
| 认证 | POST | `/api/auth/register` | 注册 | 否 | 是 |
| 认证 | POST | `/api/auth/login` | 登录 | 否 | 是 |
| 认证 | POST | `/api/auth/logout` | 退出登录 | 是 | 是 |
| 认证 | GET | `/api/auth/me` | 获取当前用户 | 是 | 否 |
| 隐私 | POST | `/api/privacy/consent` | 同意隐私说明 | 是 | 是 |
| 分析 | POST | `/api/analysis/constellation` | 生成星座分析 | 是 | 是 |
| 分析 | POST | `/api/analysis/dream` | 生成周公解梦 | 是 | 是 |
| 分析 | GET | `/api/analysis/requests/{requestId}` | 查询生成状态 | 是 | 否 |
| 记录 | GET | `/api/records` | 查询历史记录 | 是 | 否 |
| 记录 | GET | `/api/records/{recordId}` | 查询记录详情 | 是 | 否 |
| 账号 | DELETE | `/api/account` | 注销账号 | 是 | 是 |
| 隐私 | POST | `/api/privacy/delete-requests` | 提交匿名删除申请 | 否 | 是 |
| 隐私 | POST | `/api/privacy/delete-requests/{requestId}/verify` | 验证删除申请 | 否 | 是 |
| 隐私 | POST | `/api/privacy/delete-requests/{requestId}/resend` | 重发验证邮件 | 否 | 是 |
| 隐私 | GET | `/api/privacy/delete-requests/{requestId}/status` | 查询删除申请状态 | 否 | 否 |

本文档额外提供一个非业务运维接口：

| 分类 | 方法 | 路径 | 接口名 | 登录 |
| --- | --- | --- | --- | --- |
| 运维 | GET | `/api/health` | 健康检查 | 否 |

接口命名原则：

- 使用简短、稳定的英文资源名。
- 查询使用 `GET`，创建和动作使用 `POST`，账号注销使用 `DELETE`。
- 不把前端页面名称作为接口名。
- 不为同一能力提供多个别名路径。
- 接口路径一经联调，不在同版本内随意改名；需要改名时同步升级文档和调用方。

## 2. 不在本期 API 范围内

以下能力没有本期需求，不生成接口：

- 忘记密码、重置密码
- 修改用户名、邮箱或密码
- 注册邮箱验证
- 图形验证码
- 分享、导出、收藏
- 单条分析记录删除
- 报告重新生成
- 类型筛选、关键词搜索
- 管理后台业务接口
- 付费和订阅

后台审计日志只由服务端内部安全流程写入，本期不提供管理后台 API。

## 3. 通用约定

### 3.1 基础格式

- Base URL：`/api`
- 请求和响应：`application/json; charset=utf-8`
- 外部 JSON 字段：`camelCase`
- 内部 Python 和数据库字段：`snake_case`
- 时间：ISO 8601 UTC，例如 `2026-12-06T12:30:45.123Z`
- ID：数据库内部使用整数；生成请求和隐私删除申请使用 UUID
- 文本：除密码外，服务端先去除首尾空白；仅含空白视为空
- 文本长度：除非特别说明，按 Unicode 码点计数

### 3.2 统一响应

所有 `/api` 成功和错误响应统一为：

```json
{
  "code": 0,
  "message": "ok",
  "data": {}
}
```

- 成功时 `code=0`。
- 失败时 `code` 为业务错误码。
- `message` 是稳定、可展示、无敏感信息的提示。
- 无返回数据时 `data=null`。
- HTTP 状态码必须与业务结果一致。
- FastAPI 默认的 422 响应必须转换为本文档定义的统一格式。

### 3.3 请求头

| 请求头 | 必需场景 | 说明 |
| --- | --- | --- |
| `Content-Type: application/json` | 有请求体的接口 | 只接收声明类型 |
| `Cookie: __Host-session=...` | 登录接口之后的受保护接口 | HttpOnly 会话 cookie |
| `Cookie: csrf=...` | 所有变更请求 | 非 HttpOnly 的双提交 CSRF cookie |
| `X-CSRF-Token` | 所有 POST、DELETE | 值必须与 `csrf` cookie 匹配 |
| `Origin` | 所有变更请求 | 必须与站点同源 |
| `Idempotency-Key` | 两个生成接口 | 1–64 字符，建议 UUID v4 |
| `X-Privacy-Token` | 查询匿名删除申请状态 | 验证成功后获得的状态令牌 |
| `X-Request-ID` | 可选传入 | 仅接受安全字符；用于日志关联 |

### 3.4 响应头

| 响应头 | 说明 |
| --- | --- |
| `X-Request-ID` | 本次请求关联 ID |
| `Cache-Control: no-store` | 用户、记录、隐私和认证接口禁止缓存 |
| `Retry-After` | 429，或 409 正在生成时的建议重试秒数 |
| `Set-Cookie` | 登录、退出、CSRF 初始化时设置或清除 cookie |

### 3.5 Cookie

会话 Cookie：

```text
__Host-session=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800
```

CSRF Cookie：

```text
csrf=<random-token>; Secure; SameSite=Lax; Path=/
```

规则：

- `__Host-session` 不得被 JavaScript 读取。
- 前端不得将会话 token 存入 `localStorage` 或 `sessionStorage`。
- `csrf` 必须能被同源 JavaScript 读取，用于设置 `X-CSRF-Token`。
- 登录成功后轮换会话 token 和 CSRF token。
- 退出登录后清除会话和 CSRF cookie。
- 生产环境禁止关闭 `Secure`。

### 3.6 CSRF 流程

1. 页面加载后调用 `GET /api/csrf`。
2. 服务端设置 `csrf` cookie，并在响应中返回 token。
3. 前端发起 POST 或 DELETE 时同时发送 Cookie 与 `X-CSRF-Token`。
4. 服务端比较 cookie 和请求头，并校验同源 `Origin`。
5. token 缺失、不一致或 Origin 非法时返回 40301。

匿名注册、登录、公开删除申请也需要该流程，因此必须保留 `GET /api/csrf`。

### 3.7 用户数据隔离

- 用户 ID 只能从已验证的会话中获得。
- 禁止从请求体、查询参数或前端状态读取当前用户 ID。
- 所有记录查询必须同时校验 `record_id` 和当前 `user_id`。
- 越权、不存在、过期或已删除统一返回 40401。
- 前端不通过隐藏按钮实现权限控制，后端必须逐接口校验。

## 4. 公共数据模型

### 4.1 UserView

```json
{
  "userId": 12,
  "username": "Alice",
  "email": "alice@example.com",
  "privacyPolicyVersion": "V1.0",
  "currentPrivacyVersion": "V1.0",
  "privacyConsentRequired": false,
  "createdAt": "2026-12-06T12:30:45.123Z"
}
```

不得返回：

- 密码哈希
- 完整会话 token
- CSRF token
- 其他用户的信息
- 用户内部状态字段或数据库字段

### 4.2 星座分析输入

```json
{
  "birthDate": "1998-07-16",
  "birthPlace": "河北 保定",
  "gender": "女",
  "relationshipStatus": "单身",
  "occupation": "产品经理",
  "focus": "事业和情感"
}
```

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| birthDate | string | 是 | `YYYY-MM-DD`，1900-01-01 至今天减 18 年 |
| birthPlace | string | 是 | 去除首尾空白后 1–30 字 |
| gender | string | 是 | `男`、`女` |
| relationshipStatus | string | 是 | `单身`、`恋爱`、`已婚` |
| occupation | string | 是 | 去除首尾空白后 1–30 字 |
| focus | string | 是 | 去除首尾空白后 1–100 字 |

星座类型只能由出生日期和系统固定区间推算，不能由客户端提交。

### 4.3 周公解梦输入

```json
{
  "dreamContent": "我站在一片很浅的水里，水面上浮着很多纸船，远处有人喊我的名字。",
  "dreamTime": "last_night",
  "dreamTimeNote": null,
  "gender": "女",
  "ageRange": "26-35",
  "occupation": "设计师",
  "recentState": "近期压力较大",
  "focus": "事业"
}
```

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| dreamContent | string | 是 | 去除首尾空白后 10–1000 个 Unicode 码点 |
| dreamTime | string | 是 | `last_night`、`two_three_days_ago`、`within_week`、`longer` |
| dreamTimeNote | string/null | 条件 | `longer` 时必填 1–20 字；其他选项可空或最多 20 字 |
| gender | string | 是 | `男`、`女` |
| ageRange | string | 是 | `18-25`、`26-35`、`36-45`、`46-55`、`56+` |
| occupation | string | 是 | 去除首尾空白后 1–30 字 |
| recentState | string | 是 | 去除首尾空白后 1–50 字 |
| focus | string | 是 | 去除首尾空白后 1–50 字 |

做梦时间展示映射：

| API 值 | 展示文案 |
| --- | --- |
| `last_night` | 昨晚 |
| `two_three_days_ago` | 2-3 天前 |
| `within_week` | 一周内 |
| `longer` | 更久 |

### 4.4 ConstellationReport

```json
{
  "zodiac": "巨蟹座",
  "personality": "性格特点……",
  "fortune": {
    "career": "未来一个月事业运势……",
    "love": "未来一个月感情运势……",
    "health": "未来一个月健康运势……"
  },
  "luckyColor": "海蓝色",
  "luckyNumber": 7,
  "advice": "建议和提醒……"
}
```

约束：

- `zodiac` 与系统推算结果一致。
- `luckyNumber` 为 1–99 的整数。
- `personality`、三段运势和 `advice` 合计 500–800 字。
- 免责声明不在报告中返回。

### 4.5 DreamReport

```json
{
  "coreMeaning": "梦境核心寓意……",
  "interpretations": {
    "career": "事业角度解读……",
    "love": "感情角度解读……",
    "health": "健康角度解读……"
  },
  "advice": [
    "建议一",
    "建议二",
    "建议三"
  ],
  "overall": "good",
  "overallLabel": "好梦",
  "overallSummary": "整体评价说明……"
}
```

整体评价映射：

| overall | overallLabel |
| --- | --- |
| `good` | `好梦` |
| `normal` | `普通` |
| `attention` | `需要注意` |

约束：

- `advice` 为 3–5 条非空字符串。
- `overall` 与 `overallLabel` 必须匹配。
- 正文合计 600–1000 字。
- 免责声明不在报告中返回。

### 4.6 字段错误

```json
{
  "code": 40001,
  "message": "参数校验失败",
  "data": {
    "errors": [
      {
        "field": "dreamContent",
        "message": "梦境内容至少 10 个字"
      },
      {
        "field": "dreamTimeNote",
        "message": "请补充做梦时间"
      }
    ]
  }
}
```

- `field` 使用请求 JSON 中的 camelCase 字段名。
- 一次返回全部未通过字段。
- 服务端不得回显密码或完整敏感正文。
- 前端根据字段顺序聚焦第一个错误字段。

## 5. 接口详情

### 5.1 获取 CSRF token

**GET** `/api/csrf`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 不需要 |
| 用途 | 初始化或刷新双提交 CSRF token |
| 成功状态 | 200 |

响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "csrfToken": "b7c6...e91f"
  }
}
```

响应同时设置 `csrf` cookie。

规则：

- 每次登录、退出后应重新获取。
- 响应必须使用 `Cache-Control: no-store`。
- 不返回会话 token。
- CSRF token 不得写入普通业务日志。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 429 | 42901 | 异常高频请求，可选防护 |
| 500 | 50001 | 服务内部异常 |

### 5.2 注册

**POST** `/api/auth/register`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 需要 |
| 用途 | 创建账号 |
| 成功状态 | 201 |

请求体：

```json
{
  "username": "Alice",
  "password": "Pass 123",
  "confirmPassword": "Pass 123",
  "email": "alice@example.com",
  "adultConfirmed": true,
  "privacyConsent": true,
  "privacyPolicyVersion": "V1.0"
}
```

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| username | string | 是 | 去首尾空白，3–20 位 ASCII 字母、数字、下划线，不区分大小写唯一 |
| password | string | 是 | 6–20 字符，不 trim，不得全为空白 |
| confirmPassword | string | 是 | 必须与 `password` 完全一致 |
| email | string | 是 | 去首尾空白，简化邮箱格式，最长 254，不区分大小写唯一 |
| adultConfirmed | boolean | 是 | 必须为 `true` |
| privacyConsent | boolean | 是 | 必须为 `true` |
| privacyPolicyVersion | string | 是 | 必须等于服务端当前隐私版本 |

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "userId": 12,
    "username": "Alice",
    "email": "alice@example.com",
    "privacyPolicyVersion": "V1.0",
    "createdAt": "2026-12-06T12:30:45.123Z"
  }
}
```

规则：

- 注册成功不创建登录会话，也不下发 `__Host-session`。
- 注册成功后前端跳转登录页并预填用户名。
- 密码按原样哈希，数据库保存 argon2id 哈希。
- 用户名和邮箱使用规范化字段加唯一索引兜底。
- 前端重复点击不会产生重复账号。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | 字段错误、密码不一致、未确认 18+、隐私版本不正确 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 429 | 42901 | 同一 IP 或设备每小时超过 5 次或每天超过 20 次 |
| 500 | 50001 | 数据库或服务异常 |

用户名和邮箱重复使用 40001，并通过 `data.errors.field` 返回：

```json
{
  "code": 40001,
  "message": "参数校验失败",
  "data": {
    "errors": [
      {
        "field": "username",
        "message": "用户名已存在"
      }
    ]
  }
}
```

### 5.3 登录

**POST** `/api/auth/login`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 需要 |
| 用途 | 校验用户名和密码并创建独立会话 |
| 成功状态 | 200 |

请求体：

```json
{
  "username": "alice",
  "password": "Pass 123"
}
```

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| username | string | 是 | 去首尾空白，按不区分大小写匹配 |
| password | string | 是 | 不 trim，不得全为空白，按原样校验 |

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "userId": 12,
    "username": "Alice",
    "email": "alice@example.com",
    "privacyPolicyVersion": "V1.0",
    "currentPrivacyVersion": "V1.0",
    "privacyConsentRequired": false,
    "createdAt": "2026-12-06T12:30:45.123Z"
  }
}
```

响应同时：

- 设置 `__Host-session` cookie。
- 轮换 `csrf` cookie。
- 设置 `Cache-Control: no-store`。

业务规则：

- 登录失败统一提示「用户名或密码错误」。
- 用户名不存在和密码错误不得表现出不同响应结构或可观察耗时差异。
- 同一规范化用户名 + IP 在 15 分钟内失败 5 次后锁定 15 分钟。
- 登录成功后清零该用户名 + IP 的失败事件。
- 每次登录创建独立会话，其他设备会话不受影响。
- 登录成功但 `privacyConsentRequired=true` 时，只允许进入重新同意页，不得进入分析功能。
- 登录页的 `redirect` 是前端参数，不由登录 API 返回任意 URL。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | 用户名或密码为空、密码全为空格 |
| 401 | 40101 | 用户名或密码错误、账号已停用 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 429 | 42901 | 登录尝试过于频繁 |
| 500 | 50001 | 服务内部异常 |

### 5.4 退出登录

**POST** `/api/auth/logout`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 需要 |
| 用途 | 撤销当前会话并清除 cookie |
| 成功状态 | 200 |

请求体：无。

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": null
}
```

服务端操作：

1. 从当前会话 token 中读取 `token_id`。
2. 将当前 `auth_sessions.revoked_at` 设为当前时间。
3. 清除 `__Host-session` cookie。
4. 清除并重新发放或清除 `csrf` cookie。

其他设备的会话不受影响。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 401 | 40101 | 会话无效、过期或已撤销 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 500 | 50001 | 服务内部异常 |

### 5.5 获取当前用户

**GET** `/api/auth/me`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 不需要 |
| 用途 | 页面鉴权、恢复用户信息和判断隐私重新同意 |
| 成功状态 | 200 |

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "userId": 12,
    "username": "Alice",
    "email": "alice@example.com",
    "privacyPolicyVersion": "V1.0",
    "currentPrivacyVersion": "V1.0",
    "privacyConsentRequired": false,
    "createdAt": "2026-12-06T12:30:45.123Z"
  }
}
```

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 401 | 40101 | 未登录、会话过期、会话撤销、账号停用 |
| 500 | 50001 | 服务内部异常 |

前端收到 401 时跳转登录，并携带仅允许站内路径的 `redirect`。

### 5.6 同意隐私说明

**POST** `/api/privacy/consent`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 需要 |
| 用途 | 用户重新同意当前隐私说明 |
| 成功状态 | 200 |

请求体：

```json
{
  "privacyPolicyVersion": "V1.0",
  "consent": true
}
```

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "privacyPolicyVersion": "V1.0",
    "privacyConsentedAt": "2026-12-06T12:30:45.123Z",
    "privacyConsentRequired": false
  }
}
```

规则：

- `privacyPolicyVersion` 必须等于服务端当前版本。
- 重复同意同一版本视为幂等成功。
- 更新 `users.privacy_policy_version` 与 `users.privacy_consented_at`。
- 未同意当前版本前，星座和周公解梦生成接口返回 40302。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | 版本不匹配或 `consent` 不为 true |
| 401 | 40101 | 未登录或会话失效 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 500 | 50001 | 服务内部异常 |

### 5.7 生成星座分析

**POST** `/api/analysis/constellation`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 需要 |
| Idempotency-Key | 必需 |
| 用途 | 生成并保存一份星座分析报告 |
| 成功状态 | 200 |

请求头：

```text
Content-Type: application/json
X-CSRF-Token: <csrf-token>
Idempotency-Key: <1-64-character-unique-key>
```

请求体：参见「4.2 星座分析输入」。

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "recordId": 1001,
    "resultUrl": "/results/1001"
  }
}
```

处理规则：

- 6 个字段全部必填并由后端再次校验。
- 星座由系统按固定日期区间推算。
- 只有 AI 输出通过 Schema、语义和内容审核并成功保存后才返回成功。
- 失败或超时不保存 `analysis_records`。
- 同一幂等键、同一请求内容已经成功时直接返回已有记录。
- 同一幂等键、不同请求内容返回 40902。
- 同一用户在 60 秒内提交相同标准化输入时不重复调用 AI。

处理中重复请求：

```json
{
  "code": 40901,
  "message": "正在生成，请稍候",
  "data": {
    "requestId": "10000000-0000-0000-0000-000000000001",
    "status": "processing",
    "retryAfterSeconds": 1
  }
}
```

响应头同时设置：

```text
Retry-After: 1
```

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | 字段为空、长度、枚举、生日或 18+ 校验失败 |
| 401 | 40101 | 未登录或会话失效 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 403 | 40302 | 未同意当前隐私版本 |
| 409 | 40901 | 同一幂等请求正在处理中 |
| 409 | 40902 | 同一幂等键绑定了不同请求内容 |
| 429 | 42901 | 每小时 10 次、每天 50 次或同时 1 个的配额超限 |
| 500 | 50001 | 保存记录或服务内部异常 |
| 502 | 50201 | DeepSeek 调用失败、超时或输出不合格 |

配额错误示例：

```json
{
  "code": 42901,
  "message": "生成次数过多，请稍后再试",
  "data": {
    "retryAfterSeconds": 1800,
    "reason": "hourly_limit"
  }
}
```

### 5.8 生成周公解梦

**POST** `/api/analysis/dream`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 需要 |
| Idempotency-Key | 必需 |
| 用途 | 生成并保存一份周公解梦结果 |
| 成功状态 | 200 |

请求头与星座分析接口相同。

请求体：参见「4.3 周公解梦输入」。

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "recordId": 1002,
    "resultUrl": "/results/1002"
  }
}
```

处理规则：

- 7 个字段全部必填并由后端再次校验。
- `dreamTime=longer` 时 `dreamTimeNote` 必填。
- AI 输出建议数、整体评价映射、字数和内容安全必须全部通过。
- 失败、超时或审核不通过时不保存记录。
- 幂等、60 秒去重和配额规则与星座分析接口一致。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | 字段为空、长度、枚举或做梦时间补充说明错误 |
| 401 | 40101 | 未登录或会话失效 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 403 | 40302 | 未同意当前隐私版本 |
| 409 | 40901 | 同一幂等请求正在处理中 |
| 409 | 40902 | 同一幂等键绑定了不同请求内容 |
| 429 | 42901 | 配额或并发限制超限 |
| 500 | 50001 | 保存记录或服务内部异常 |
| 502 | 50201 | DeepSeek 调用失败、超时、格式错误或内容审核失败 |

### 5.9 查询生成状态

**GET** `/api/analysis/requests/{requestId}`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 不需要 |
| 用途 | 409 后轮询生成状态 |
| 成功状态 | 200 |

路径参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| requestId | string | 生成请求 UUID |

处理中：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "requestId": "10000000-0000-0000-0000-000000000001",
    "status": "processing",
    "retryAfterSeconds": 2
  }
}
```

成功：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "requestId": "10000000-0000-0000-0000-000000000001",
    "status": "succeeded",
    "recordId": 1001,
    "resultUrl": "/results/1001"
  }
}
```

失败：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "requestId": "10000000-0000-0000-0000-000000000001",
    "status": "failed",
    "errorCode": 50201,
    "message": "生成结果不符合要求，请重试"
  }
}
```

规则：

- 状态查询本身成功时统一返回 HTTP 200 和 `code=0`。
- 生成失败通过 `data.status` 与 `data.errorCode` 表达。
- 只能查询当前用户自己的请求。
- 生成请求不存在、过期、已清理或越权时返回 40401。
- 前端按 1s、2s、4s、8s 轮询，最长约 30 秒。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | requestId 格式错误 |
| 401 | 40101 | 未登录或会话失效 |
| 404 | 40401 | 请求不存在、过期或无权访问 |
| 500 | 50001 | 服务内部异常 |

### 5.10 查询历史记录

**GET** `/api/records`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 不需要 |
| 用途 | 按时间倒序查询当前用户未过期的分析记录 |
| 成功状态 | 200 |

查询参数：

| 参数 | 类型 | 必填 | 默认 | 规则 |
| --- | --- | --- | --- | --- |
| cursor | string | 否 | 空 | 上一页返回的不透明游标 |
| limit | integer | 否 | 10 | 1–50 |

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "items": [
      {
        "recordId": 1002,
        "type": "dream",
        "typeLabel": "周公解梦",
        "summary": "好梦：你的梦境像一条缓缓流动的河流……",
        "overallRating": "good",
        "createdAt": "2026-12-06T12:40:00.000Z",
        "expiresAt": "2027-12-06T12:40:00.000Z",
        "resultUrl": "/results/1002"
      },
      {
        "recordId": 1001,
        "type": "constellation",
        "typeLabel": "星座分析",
        "summary": "巨蟹座：你重视安全感，也更愿意……",
        "overallRating": null,
        "createdAt": "2026-12-06T12:30:00.000Z",
        "expiresAt": "2027-12-06T12:30:00.000Z",
        "resultUrl": "/results/1001"
      }
    ],
    "nextCursor": "eyJjcmVhdGVkQXQiOiIuLi4iLCJpZCI6MTAwMX0",
    "total": 2
  }
}
```

规则：

- 仅返回 `user_id = currentUser.id` 且 `expires_at > now` 的记录。
- 排序固定为 `createdAt DESC, recordId DESC`。
- 两类记录混合展示，不提供类型筛选。
- `summary` 已由服务端截断：
  - 星座分析：星座名 + 性格特点前 40 个字素。
  - 周公解梦：整体评价 + 核心寓意前 60 个字素。
- `nextCursor=null` 表示没有更多记录。
- `total` 只统计当前用户未过期记录。
- 前端负责对 `summary` 转义后展示。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | limit 或 cursor 非法 |
| 401 | 40101 | 未登录或会话失效 |
| 500 | 50001 | 服务内部异常 |

### 5.11 查询记录详情

**GET** `/api/records/{recordId}`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 不需要 |
| 用途 | 结果页和历史详情页加载完整记录 |
| 成功状态 | 200 |

路径参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| recordId | integer | 分析记录 ID |

星座记录响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "recordId": 1001,
    "type": "constellation",
    "typeLabel": "星座分析",
    "input": {
      "birthDate": "1998-07-16",
      "birthPlace": "河北 保定",
      "gender": "女",
      "relationshipStatus": "单身",
      "occupation": "产品经理",
      "focus": "事业和情感"
    },
    "report": {
      "zodiac": "巨蟹座",
      "personality": "性格特点……",
      "fortune": {
        "career": "事业运势……",
        "love": "感情运势……",
        "health": "健康运势……"
      },
      "luckyColor": "海蓝色",
      "luckyNumber": 7,
      "advice": "建议和提醒……"
    },
    "createdAt": "2026-12-06T12:30:00.000Z",
    "expiresAt": "2027-12-06T12:30:00.000Z"
  }
}
```

解梦记录响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "recordId": 1002,
    "type": "dream",
    "typeLabel": "周公解梦",
    "input": {
      "dreamContent": "梦境正文……",
      "dreamTime": "last_night",
      "dreamTimeNote": null,
      "gender": "女",
      "ageRange": "26-35",
      "occupation": "设计师",
      "recentState": "近期压力较大",
      "focus": "事业"
    },
    "report": {
      "coreMeaning": "核心寓意……",
      "interpretations": {
        "career": "事业解读……",
        "love": "感情解读……",
        "health": "健康解读……"
      },
      "advice": [
        "建议一",
        "建议二",
        "建议三"
      ],
      "overall": "good",
      "overallLabel": "好梦",
      "overallSummary": "评价说明……"
    },
    "createdAt": "2026-12-06T12:40:00.000Z",
    "expiresAt": "2027-12-06T12:40:00.000Z"
  }
}
```

规则：

- 查询必须同时匹配 `recordId` 和当前 `userId`。
- 记录不存在、过期、已删除或不属于当前用户时统一返回 40401。
- API 返回解密后的原始输入与完整报告。
- 服务端不得记录完整解密载荷。
- 结果页刷新时重新调用本接口，不依赖内存中的生成响应。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | recordId 不是合法整数 |
| 401 | 40101 | 未登录或会话失效 |
| 404 | 40401 | 记录不存在、过期、删除或越权 |
| 500 | 50001 | 解密或服务内部异常 |

### 5.12 注销账号

**DELETE** `/api/account`

| 项目 | 内容 |
| --- | --- |
| 登录 | 需要 |
| CSRF | 需要 |
| 用途 | 永久删除当前账号及全部关联业务数据 |
| 成功状态 | 200 |

请求体：

```json
{
  "password": "Pass 123",
  "confirmDelete": true
}
```

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| password | string | 是 | 重新校验当前账号密码 |
| confirmDelete | boolean | 是 | 必须为 `true` |

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": null
}
```

服务端操作：

1. 校验当前密码、CSRF 和二次确认。
2. 单一事务删除 `analysis_records`、`analysis_requests` 和 `auth_sessions`。
3. 删除或匿名化关联隐私申请。
4. 审计日志去标识化。
5. 删除 `users` 行。
6. 清除缓存和所有登录 cookie。

规则：

- 任一步失败回滚，不留下半删除账号。
- 成功后所有设备的会话失效。
- 历史记录、结果页和详情接口立即返回 404。
- 备份内残留数据在 30 天内随备份轮转删除。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | 密码为空、密码错误或未二次确认 |
| 401 | 40101 | 未登录或会话失效 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 500 | 50001 | 删除事务失败 |

### 5.13 提交匿名删除申请

**POST** `/api/privacy/delete-requests`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 需要 |
| 用途 | 为无法登录的用户创建邮箱验证删除申请 |
| 成功状态 | 202 |

请求体：

```json
{
  "email": "alice@example.com"
}
```

成功响应：

```json
{
  "code": 0,
  "message": "申请已受理",
  "data": {
    "requestId": "20000000-0000-0000-0000-000000000001",
    "status": "pending_verification",
    "requestedAt": "2026-12-06T13:00:00.000Z",
    "verificationExpiresAt": "2026-12-07T13:00:00.000Z"
  }
}
```

规则：

- 无论邮箱是否已注册，只要格式合法，返回相同的 HTTP 状态、`code` 和数据结构。
- 只有邮箱对应账号存在时，系统才发送验证邮件。
- 删除范围固定为 `all`。
- 验证令牌 24 小时有效且只能使用一次。
- 数据库只保存验证令牌哈希。
- 邮件验证链接应先打开前端隐私验证页，再由前端调用验证接口，避免邮件扫描器直接消费 token。
- 按 IP + 联系邮箱限流：每小时 3 次、每天 10 次。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | 邮箱为空或格式错误 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 429 | 42901 | 匿名删除申请频率超限 |
| 500 | 50001 | 服务或邮件发送异常 |

### 5.14 验证匿名删除申请

**POST** `/api/privacy/delete-requests/{requestId}/verify`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 需要 |
| 用途 | 使用邮件中的一次性 token 验证申请 |
| 成功状态 | 200 |

路径参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| requestId | string | 删除申请 UUID |

请求体：

```json
{
  "token": "one-time-verification-token"
}
```

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "requestId": "20000000-0000-0000-0000-000000000001",
    "status": "processing",
    "statusToken": "privacy-status-token",
    "statusTokenExpiresAt": "2027-01-05T13:00:00.000Z"
  }
}
```

规则：

- token 验证成功后立即标记 `verified_at`，并进入 `verified` 或 `processing`。
- 验证 token 只能使用一次。
- 返回的 `statusToken` 只用于查询申请状态。
- 前端不得把 `statusToken` 写入登录 token 的存储位置，不得记录到日志。
- 响应设置 `Cache-Control: no-store`。
- 删除处理完成后发送完成通知。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | token 为空或 requestId 格式错误 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 404 | 40401 | 申请不存在 |
| 410 | 41001 | 验证 token 已过期、已使用或不匹配 |
| 500 | 50001 | 服务内部异常 |

### 5.15 重发匿名删除验证邮件

**POST** `/api/privacy/delete-requests/{requestId}/resend`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 需要 |
| 用途 | 为尚未验证或已过期的申请重发验证邮件 |
| 成功状态 | 202 |

请求体：

```json
{
  "email": "alice@example.com"
}
```

成功响应：

```json
{
  "code": 0,
  "message": "申请已受理",
  "data": {
    "requestId": "20000000-0000-0000-0000-000000000001",
    "status": "pending_verification",
    "verificationExpiresAt": "2026-12-07T13:10:00.000Z"
  }
}
```

规则：

- 只有 requestId 存在、邮箱匹配且状态允许重发时，实际发送新邮件。
- 为防止枚举，其他情况也返回相同的 202 响应，但不发送邮件。
- 重发会生成新 token，并立即使旧 token 失效。
- 仍按 IP + 联系邮箱每小时 3 次、每天 10 次限流。
- 返回新的验证过期时间，不返回验证 token 本身。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | requestId 或邮箱格式错误 |
| 403 | 40301 | CSRF 或 Origin 校验失败 |
| 429 | 42901 | 重发频率超限 |
| 500 | 50001 | 服务或邮件发送异常 |

### 5.16 查询匿名删除申请状态

**GET** `/api/privacy/delete-requests/{requestId}/status`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 不需要 |
| 用途 | 使用验证成功后的状态令牌查询处理进度 |
| 成功状态 | 200 |

路径参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| requestId | string | 删除申请 UUID |

请求头：

```text
X-Privacy-Token: <verification-success-status-token>
```

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "requestId": "20000000-0000-0000-0000-000000000001",
    "status": "processing",
    "statusLabel": "处理中",
    "requestedAt": "2026-12-06T13:00:00.000Z",
    "completedAt": null,
    "updatedAt": "2026-12-06T13:05:00.000Z"
  }
}
```

状态映射：

| status | statusLabel |
| --- | --- |
| `pending_verification` | 待验证 |
| `verified` | 已验证 |
| `processing` | 处理中 |
| `done` | 已完成 |
| `expired` | 已过期 |
| `rejected` | 已拒绝 |

规则：

- 必须同时匹配 requestId 和状态令牌哈希。
- 不返回联系邮箱、验证 token 或删除数据正文。
- 状态令牌必须使用 `status_token_expires_at` 校验有效期。
- 响应设置 `Cache-Control: no-store`。

错误：

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | 40001 | requestId 或 token 格式错误 |
| 404 | 40401 | 申请不存在或 token 不匹配 |
| 410 | 41001 | 状态令牌已过期 |
| 500 | 50001 | 服务内部异常 |

### 5.17 健康检查

**GET** `/api/health`

| 项目 | 内容 |
| --- | --- |
| 登录 | 不需要 |
| CSRF | 不需要 |
| 用途 | 部署探活和基础依赖检查 |
| 成功状态 | 200 |

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "status": "ok",
    "database": "ok",
    "time": "2026-12-06T13:10:00.000Z"
  }
}
```

规则：

- 只检查应用和数据库连通性。
- 不做真实 DeepSeek 调用，避免消耗配额和费用。
- 不返回数据库路径、模型密钥、版本号清单或内部配置。

异常时返回：

```json
{
  "code": 50001,
  "message": "服务不可用",
  "data": null
}
```

HTTP 使用 503。

## 6. 统一错误码

本文档沿用项目总览错误码，并补充 CSRF 与隐私同意两个接口级错误码：

| code | HTTP | 含义 | 前端处理 |
| --- | --- | --- | --- |
| 40001 | 400 | 参数校验失败 | 展示字段错误并聚焦第一个错误 |
| 40101 | 401 | 未登录、会话过期、会话撤销或账号停用 | 跳转登录页 |
| 40301 | 403 | CSRF、Origin 或同源安全校验失败 | 刷新 CSRF 或页面后重试 |
| 40302 | 403 | 未同意当前隐私说明 | 进入重新同意页 |
| 40401 | 404 | 资源不存在、过期、删除或越权 | 展示统一 404 |
| 40901 | 409 | 幂等请求处理中 | 展示生成中并轮询 |
| 40902 | 409 | 同一幂等键绑定不同请求内容 | 提示重新提交 |
| 41001 | 410 | 验证 token 或状态 token 已过期、已使用 | 提示重新验证或重发 |
| 42901 | 429 | 登录、注册、生成、重发或配额超限 | 展示恢复时间 |
| 50001 | 500 | 服务内部异常 | 展示通用失败提示 |
| 50201 | 502 | AI 调用失败、超时或输出不符合要求 | 保留表单并允许重试 |

请求体超限可使用 40001 + HTTP 413，不需要新增业务码。

## 7. 限流与配额

| 场景 | 限制 | 超限 HTTP / code |
| --- | --- | --- |
| 注册 | 同一 IP 或设备每小时 5 次、每天 20 次 | 429 / 42901 |
| 登录失败 | 同一规范化用户名 + IP，15 分钟 5 次后锁定 15 分钟 | 429 / 42901 |
| 星座/解梦生成 | 每用户每小时 10 次、每天 50 次、同时 1 个 | 429 / 42901 |
| 匿名删除申请 | IP + 邮箱每小时 3 次、每天 10 次 | 429 / 42901 |

规则：

- 每小时和每天使用滚动窗口，不按自然日重置。
- 生成失败和超时也消耗生成次数。
- 同一幂等键重试不重复消耗配额。
- 429 必须同时返回 `Retry-After` 和 `data.retryAfterSeconds`。
- 公开接口的限流响应不得泄露账号或邮箱是否存在。

## 8. 幂等与生成流程

### 8.1 幂等键

客户端规则：

- 每次新表单提交生成一个 1–64 字符的随机 key，推荐 UUID v4。
- 用户修改任一输入后必须生成新 key。
- 同一输入重复点击、超时重试、刷新后重试复用同一 key。
- 多标签页对同一表单内容重试时允许复用同一 key。

服务端规则：

- `(userId, Idempotency-Key)` 唯一。
- key 绑定标准化请求体的 SHA-256。
- 同 key、同内容、处理中返回 40901。
- 同 key、同内容、已完成返回已有 `recordId`。
- 同 key、不同内容返回 40902。
- 失败或超时允许同 key 重试。
- 额外按 `userId + type + requestHash` 做 60 秒去重。

### 8.2 前端轮询

```text
POST /api/analysis/constellation
  -> 200: 跳转 /results/{recordId}
  -> 409: 读取 data.requestId
  -> GET /api/analysis/requests/{requestId}
       processing: 等待 1s、2s、4s、8s 后继续
       succeeded: 跳转 /results/{recordId}
       failed: 展示失败并允许重试
  -> 总等待达到约 30 秒: 展示超时，允许复用幂等键重试
```

## 9. 隐私删除流程

```text
POST /api/privacy/delete-requests
  -> 202 + requestId
  -> 若邮箱对应账号存在，发送验证邮件

邮件链接 -> 前端 /privacy/verify
  -> POST /api/privacy/delete-requests/{requestId}/verify
  -> 200 + statusToken

GET /api/privacy/delete-requests/{requestId}/status
  X-Privacy-Token: statusToken
  -> pending_verification / verified / processing / done / expired / rejected
```

前端不得：

- 在页面中显示“该邮箱已注册/未注册”。
- 在普通日志中记录验证 token。
- 把验证 token 当成登录 token。
- 跳过邮箱验证直接调用内部删除接口。

## 10. 前端调用约定

统一 `api` 模块要求：

- `credentials: "include"`。
- 自动读取 `csrf` cookie 并设置 `X-CSRF-Token`。
- 统一解析 `{code, message, data}`。
- 统一处理 401、403、404、409、429、500 和 502。
- 不把会话 token、验证 token 或状态 token写入普通日志。
- 对用户输入和 AI 输出默认使用 `textContent`，不把未净化 HTML 传入 `innerHTML`。

页面依赖：

| 页面 | 主要接口 |
| --- | --- |
| 登录 | `/api/csrf`、`/api/auth/login` |
| 注册 | `/api/csrf`、`/api/auth/register` |
| 主页面 | `/api/auth/me`、`/api/auth/logout` |
| 隐私重新同意 | `/api/auth/me`、`/api/privacy/consent` |
| 星座分析 | `/api/auth/me`、`/api/privacy/consent`、`/api/analysis/constellation` |
| 周公解梦 | `/api/auth/me`、`/api/privacy/consent`、`/api/analysis/dream` |
| 生成中轮询 | `/api/analysis/requests/{requestId}` |
| 历史记录 | `/api/records` |
| 结果/详情 | `/api/records/{recordId}` |
| 隐私页 | `/api/privacy/delete-requests` |
| 删除验证 | `/api/privacy/delete-requests/{requestId}/verify` |
| 删除状态 | `/api/privacy/delete-requests/{requestId}/status` |
| 账号注销 | `/api/account` |

## 11. 安全要求

- 所有业务接口使用 HTTPS。
- 所有变更请求校验 CSRF 和同源 Origin。
- 会话 token 只存在于 HttpOnly cookie。
- 登录、注册、匿名删除申请和生成接口必须限流。
- 密码、CSRF token、会话 token、验证 token、完整输入和 AI 原始输出不得进入日志。
- 出生信息、梦境内容和报告只在必要范围内解密和使用。
- 用户输入和 AI 输出按纯文本或安全 Markdown 渲染。
- 所有记录查询必须带当前用户所有权条件。
- 对外错误不包含堆栈、SQL、数据库路径或模型原始响应。
- 登录失败、匿名删除申请等接口对账号或邮箱是否存在保持不可枚举。
- 响应启用 CSP、HSTS、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`。

## 12. 验收清单

接口联调前逐项确认：

- [ ] 16 个必需接口全部实现，路径与方法一致。
- [ ] 每个接口均返回 `{code, message, data}`。
- [ ] 每个错误都使用正确的 HTTP 状态码与业务码。
- [ ] 注册、登录、隐私动作和所有写接口校验 CSRF。
- [ ] 登录 cookie 为 HttpOnly、Secure、SameSite=Lax。
- [ ] 退出只撤销当前会话。
- [ ] 隐私版本升级后，未重新同意不能生成分析。
- [ ] 两个生成接口必须携带 `Idempotency-Key`。
- [ ] 相同 key 重试不会产生第二条记录。
- [ ] 不同内容复用 key 返回 40902。
- [ ] 409 响应包含 `requestId`、状态和重试时间。
- [ ] 生成失败、超时或审核不通过时不保存记录。
- [ ] 历史接口只返回当前用户未过期记录。
- [ ] 用户 A 无法读取、轮询或操作用户 B 的数据。
- [ ] 记录不存在与越权统一返回 404。
- [ ] 账号注销删除全部关联业务数据并撤销所有会话。
- [ ] 匿名删除申请的公开响应不泄露邮箱是否存在。
- [ ] 验证 token 和状态 token 只通过哈希保存。
- [ ] 429 返回 `Retry-After`。
- [ ] 用户输入与 AI 输出不会被当作 HTML 执行。
- [ ] 日志中不出现密码、token 或完整敏感正文。
