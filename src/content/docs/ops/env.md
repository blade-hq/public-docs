---
title: "环境变量参考"
description: 环境变量参考的配置、使用步骤、接口行为和排查说明。
---

blade-agent 通过 `.env` 文件配置。复制模板后按需修改：

```bash
cp .env.example .env
```

## LLM 提供者

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `API_KEY` | 是 | - | LLM 提供者 API Key |
| `BASE_URL` | 是 | - | LLM API 地址（如 `https://openrouter.ai/api/v1`） |
| `MODEL_ID` | 是 | - | 默认模型 ID |
| `BLADE_ALLOWED_MODELS` | 否 | 全部 | 前端模型选择器白名单，逗号分隔，按子串匹配 |
| `BLADE_MODEL_ALIASES` | 否 | - | 模型显示别名，格式 `实际ID:显示名,实际ID:显示名` |
| `ENABLE_THINKING` | 否 | `true` | 是否启用 LLM 思考/推理 |
| `CONTEXT_WINDOW` | 否 | - | 上下文窗口大小（token），用于前端显示压力百分比 |
| `SUPPORTS_VISION` | 否 | `true` | 是否支持视觉输入 |
| `TOOL_RESULT_IMAGE_MODE` | 否 | `user_message` | 工具结果图片呈现方式：`inline` / `user_message` / `disabled` |
| `LLM_BACKEND` | 否 | 自动探测 | 手动指定后端类型：`sglang` / `vllm` |
| `SSL_VERIFY` | 否 | `false` | 是否校验 HTTPS 证书 |
| `PROVIDER_ORDER` | 否 | - | OpenRouter provider 路由，逗号分隔 |

## 认证

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `OAUTH_CONFIG_YAML_PATH` | 否 | `configs/oauth_config.yaml` | OAuth 配置文件路径 |
| `BLADE_AUTH_SESSION_SECRET` | 否 | 留空回退 `oauth.client_secret` | SessionMiddleware secret，用于 OAuth state 会话；`2612.0.0` 起不再提供共享默认值，生产环境请填自己的随机值 |

OAuth 配置模板：

| 文件 | 场景 |
|------|------|
| `configs/oauth_config.local.yaml` | 本地 Casdoor 统一登录 |
| `configs/oauth_config.box.yaml` | 盒子部署 |
| `configs/oauth_config.mock.yaml` | 本地 mock 模式（不起 Casdoor） |
| `configs/oauth_config.server.yaml` | HTTPS 反代 / 独立 SSO |

## 服务地址

平台内各服务的地址统一用 `BLADE_SERVICE_*` 表达，不再按服务各自维护一套变量名。留空即视为该服务未配置，依赖它的功能不可用。

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_SERVICE_HUB_URL` | 否 | - | Blade Hub（技能与能力中心）地址；技能的唯一来源，留空即无技能可装 |
| `BLADE_SERVICE_OS_URL` | 否 | - | Blade OS 后端地址 |
| `BLADE_SERVICE_AGENT_URL` | 否 | - | Blade Agent 自身对外可达地址 |
| `BLADE_SERVICE_OAUTH_URL` | 否 | - | Blade OAuth 地址 |
| `BLADE_SERVICE_LLM_GATEWAY_URL` | 否 | - | LLM Gateway 地址 |
| `BLADE_SERVICE_GITEA_URL` | 否 | - | Gitea 地址 |
| `BLADE_SERVICE_TILE_URL` | 否 | - | 地图瓦片服务地址 |
| `BLADE_SERVICE_SANDBOX_URL` | 否 | - | BSS 单执行节点地址（`host:port`，gRPC），未登记节点的部署使用 |

浏览器可见的服务地址还要写进固定文件 `/etc/blade/endpoints.json`，容器内默认读这个路径。

## 技能

`2612.0.0` 起技能只从 Blade Hub 获取，本地技能源注入已退役。

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_SKILL_PATHS` | - | - | **已退役**。只要非空，服务在启动准备阶段直接报错退出 |
| `SKILLS_PATH` | - | - | **已退役**，不再读取 |
| `BLADE_SKILL_DOWNLOAD_CACHE` | - | - | **已退役**，不再读取 |

升级时请从 `.env`、Compose 文件和 `--env` 传参里删除这三个变量。已有会话里的技能快照与内置技能不受影响，自定义技能需先发布到 Blade Hub 再安装。

## 容器运行时

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_AGENT_PORT` | 否 | `8020` | 对外监听端口（nginx） |
| `BLADE_AGENT_INTERNAL_PORT` | 否 | `18020` | Python uvicorn 第一个 worker 的内部端口，必须与对外端口不同，且不能是 `18021` |
| `BLADE_AGENT_PYTHON_WORKERS` | 否 | `1` | Python worker 数量，取值 1–16 |
| `BLADE_RUNNER_METRICS_URLS` | 否 | - | runner 指标地址，多个用逗号分隔，设置后由入口脚本透传给 Go 服务 |

容器内的 Go 服务固定监听 `127.0.0.1:18021`，Python worker 从 `BLADE_AGENT_INTERNAL_PORT` 起按 2 递增分配端口。

## 可观测性

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `TRACING_BACKENDS` | 否 | 自动 | 启用的 tracing 后端：`helicone,langfuse` |
| `SENTRY_DSN` | 否 | - | Sentry 错误追踪 DSN |
| `POSTHOG_KEY` | 否 | - | PostHog 前端行为打点 Key |
| `POSTHOG_HOST` | 否 | - | PostHog 服务地址 |
| `LANGFUSE_SECRET_KEY` | 否 | - | Langfuse Secret Key |
| `LANGFUSE_PUBLIC_KEY` | 否 | - | Langfuse Public Key |
| `LANGFUSE_HOST` | 否 | - | Langfuse 服务地址 |
| `HELICONE_API_KEY` | 否 | - | Helicone API Key |

## 搜索与网络

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BRAVE_SEARCH_API_KEY` | 否 | - | 设置后注册 WebSearch 工具 |
| `BRAVE_SEARCH_BASE_URL` | 否 | Brave 官方 | Brave Search API 地址 |
| `JINA_API_KEY` | 否 | - | 设置后注册 WebFetch 工具 |
| `JINA_BASE_URL` | 否 | `https://r.jina.ai` | Jina Reader API 地址 |

## 沙箱

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `SANDBOX_IMAGE` | 否 | 阿里云最新稳定版 | 沙箱镜像全名（含 tag） |
| `BLADE_AGENT_HOST_DIR` | 否 | `.` | 宿主机项目根目录（容器部署时需设置） |
| `SANDBOX_MAX_PIPE_CAPTURE_BYTES` | 否 | 10485760 | 单条管道最大缓冲字节数（约 10MiB） |
| `SANDBOX_PIP_INDEX_URL` | 否 | - | 沙箱内 pip 源地址 |
| `SANDBOX_NPM_CONFIG_REGISTRY` | 否 | - | 沙箱内 npm 源地址 |

## 沙箱调度（BSS）

`2612.0.0` 起持久沙箱由 BSS（blade-sandbox-service）提供，Blade Agent 不再在本机 Docker 里直接拉起沙箱容器。两种接入模式二选一。

BSS 集群（含只有一台 combined 节点的情况）：

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_SANDBOX_CLUSTER_URL` | 是 | - | BSS 控制面地址（可从 Blade Agent 网络访问） |
| `BLADE_OS_SERVICE_TOKEN` | 是 | - | 值为 BSS 的 `BLADE_SANDBOX_CONTROL_TOKEN`；不要填 OS 的另一份密钥 |

未登记的单执行节点（不配 `BLADE_SANDBOX_CLUSTER_URL`，改配下面三项）：

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_SERVICE_SANDBOX_URL` | 是 | - | 该节点地址，形如 `192.0.2.10:19090` |
| `BLADE_SERVICE_SANDBOX_PANEL_URL` | 是 | - | 该节点管理面板地址 |
| `BLADE_SANDBOX_SERVICE_TOKEN` | 是 | - | 该节点的服务凭据 |

跨机器部署时，沙箱回连 Blade Agent 和代码仓库要使用可达地址，不能依赖沙箱侧的 `host.docker.internal`：

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_PUBLIC_API_URL` | 否 | - | 沙箱可达的 Blade Agent 公开地址 |
| `BLADE_SERVICE_GITEA_URL` | 否 | - | 沙箱可达的 Gitea 地址 |

会话 runner 不需要配置上面这些路由与集群级凭据：它从 Blade Agent 拿到本次执行的节点地址、凭据和绑定。

## 记忆

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_MEMORY_CONFIG` | 否 | `workspace/.blade/memory/config.yaml` | 记忆后端配置 YAML 路径 |

记忆配置示例（`configs/memory.example.yaml`）：

```yaml
version: 1
lexical:
  tokenizer: simple
  min_score: 0.05
  top_k: 8
```

`2612.0.0` 起记忆后端只保留词法检索。旧配置里的 `mode: auto|vector` 仍能读，但只会走词法检索，`vector.*`（含 embedding 提供者与维度）全部被忽略。不再需要 embedding key，也不要再按向量维度规划存储。

## 其他

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `BLADE_OS_PATH` | 否 | `http://localhost:5178/` | BladeOS 地址 |
| `BLADE_GIS_MAP_URL` | 否 | - | GIS 地图 iframe URL |
| `BLADE_AGENT_MCP_ENABLED` | 否 | `true` | MCP 总开关 |
| `BLADE_ENABLE_HTML_RENDER_TOOL` | 否 | `false` | 启用 RenderHtml 工具 |
| `DOCUMENT_READER` | 否 | `light` | 文档读取方案：`light` / `docling` |
| `MULTICA_SERVER_URL` | 否 | `http://localhost:8080` | Multica 服务地址 |
| `ASR_PROVIDER` | 否 | `volcengine` | 语音识别提供者：`volcengine` / `qwen` |

## 平台环境变量桶

平台级环境变量通过管理后台统一配置，对所有会话生效。管理员可在 Blade OS 的系统设置中管理这些变量，无需修改 `.env` 文件或重启服务。

平台环境变量桶适合配置所有用户共享的 API Key、服务地址等。

## 用户自定义环境变量

用户可在 Blade OS 的个人设置中添加自己的环境变量，这些变量仅对当前用户的会话生效，不影响其他用户。

用户自定义变量会覆盖平台环境变量桶中的同名变量。

## 功能开关

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `BLADE_DISABLE_SUBAGENT` | `false` | 设为 `true` 禁用子智能体，智能体将不会创建子任务 |
| `BLADE_AGENT_MCP_ENABLED` | `true` | MCP 总开关 |
| `BLADE_ENABLE_HTML_RENDER_TOOL` | `false` | 启用 RenderHtml 工具 |

## 调试

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `AGENT_STREAM_DEBUG` | 否 | - | 设为 `1` 启用流式调试 |
| `AGENT_EVENT_LOG` | 否 | - | 设为 `1` 启用事件日志 |
