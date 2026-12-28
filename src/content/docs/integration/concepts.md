---
title: "接入核心概念"
description: Agent Kit SDK 的版本匹配、会话、工作区、Token、工作模式和消息流程。
appliesTo: ">=2608.0.0"
---

## 快速开始

:::note[SDK 版本必须和后端版本一致]
安装 SDK 时，版本号要和 Blade Agent 后端版本对应。优先请求无需鉴权的 `GET /api/version`；也可以在 Web UI 展开左侧边栏后，在左上角产品名下方查看：

<img src="../../images/ba-version-location.png" alt="后端版本号位置">

例如接口返回 `{"version":"2608.0.4","min_sdk":"1.1.1"}`，前端 SDK 安装 `@blade-hq/agent-kit@2608.0.4`，Python SDK 安装项目发布清单中对应的 `2608.0.4` 包。不要使用 `^2608.0.4` 这类范围，先钉住精确版本。
:::

下载示例工程，填入后端地址和 Token 即可运行：

| 示例 | 下载 | 说明 |
|------|------|------|
| React | [examples-react.zip](../../downloads/examples-react.zip) | Vite + React 19，内置 ChatView |
| Vue | [examples-vue.zip](../../downloads/examples-vue.zip) | Vite + Vue 3，使用 /client 自建 UI |
| Python | [examples-python.zip](../../downloads/examples-python.zip) | 异步脚本：流式对话、Headless、文件上传 |

下载后参照 `.env.example` 配置后端地址和 API Token，然后 `pnpm install && pnpm dev`（前端）或 `pip install -r requirements.txt && python quickstart.py`（Python）。

:::caution[端口]
后端地址必须用 `:8020` 端口（`http://<host>:8020`）。同主机 `:80` 端口是 Blade OS，API 前缀为 `/api/v1/*`，与 SDK 不兼容。
:::

## 会话（Session）

会话是一次智能体交互的完整上下文。每个会话有唯一的 `session_id`，包含消息历史、工具调用记录和工作区文件。

```ts
const { session_id } = await client.sessions.createSession("用户任务")
```

## 工作目录（Workspace）

每个会话拥有独立的文件系统目录。上传的业务文件存放在此，智能体可以读写这些文件。

```ts
// 上传文件到会话工作区
await client.sessions.uploadFiles(session_id, ".", [
  { file: new File([buffer], "report.md"), name: "report.md" },
])
```

## 访问凭证（Token）

SDK 使用 Bearer Token 鉴权。通过 API Key（`sk-blade-v3-...`）进行身份验证，长期有效，由已登录用户通过 Web UI 或 SDK 创建。

```ts
const client = new BladeClient({
  baseUrl: "http://<host>:8020",
  token: "sk-blade-v3-...",
})
```

## 工作模式

| 模式 | 字段值 | 用途 |
| --- | --- | --- |
| 先规划再执行 | `planning` | 拆需求、列计划、评审方案，不执行工具 |
| 直接执行 | `executing` | 调用工具、读写文件、完成业务动作 |

真实业务请求默认使用直接执行（`executing`）：

```ts
socket.emit("chat:send", {
  session_id,
  message: "分析上传的报告",
  mode: "executing",
})
```

## 整体流程

Blade Agent API 基础地址：`http://<host>:8020`

```
┌──────────────┐         ┌──────────────────┐         ┌──────────────┐
│  用户/宿主应用  │         │  Agent Kit SDK   │         │  Blade Agent │
└──────┬───────┘         └────────┬─────────┘         └──────┬───────┘
       │                          │                          │
       │  1. 准备 API Key         │                          │
       │  sk-blade-v3-...         │                          │
       │                          │                          │
       │  2. new BladeClient()    │                          │
       │─────────────────────────>│                          │
       │                          │                          │
       │  3. createSession()      │  POST /api/sessions      │
       │─────────────────────────>│─────────────────────────>│
       │                          │  { session_id }          │
       │                          │<─────────────────────────│
       │                          │                          │
       │  4. uploadFiles /        │  REST / Socket.IO        │
       │     chat:send            │─────────────────────────>│
       │─────────────────────────>│                          │
       │                          │  turn:start              │
       │                          │  turn:patch (流式)       │
       │                          │  turn:end                │
       │                          │<─────────────────────────│
       │                          │  chat:end                │
       │          结果             │<─────────────────────────│
       │<─────────────────────────│                          │
       │                          │                          │
```

## SDK 包入口

| 入口 | 用途 |
| --- | --- |
| `@blade-hq/agent-kit/client` | 纯 JS Client，所有平台通用 |
| `@blade-hq/agent-kit/react` | React Provider、Hooks、Stores |
| `@blade-hq/agent-kit/chat` | React 聊天组件 ChatView |
| `@blade-hq/agent-kit/style.css` | React 组件样式 |
