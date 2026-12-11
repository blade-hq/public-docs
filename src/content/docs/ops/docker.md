---
title: "Docker 部署"
description: Docker 部署的配置、使用步骤、接口行为和排查说明。
---

## 服务依赖关系

```mermaid
graph TD
    A[Blade OAuth（兼容 Casdoor 接口）] --> C[blade-agent]
    B[Blade Hub（技能注册中心）] --> C
    C --> D[Blade OS]
    E[LLM Gateway] --> C
    F[Langfuse] -.-> C
    G[PostgreSQL] --> A
    H[Docker Engine] --> C

    style A fill:#f9d,stroke:#333,color:#222
    style C fill:#9df,stroke:#333,color:#222
    style D fill:#9fd,stroke:#333,color:#222
```

## 启动顺序

服务必须按以下顺序启动，确保依赖就绪：

| 启动顺序 | 服务 | 端口 | 地址 |
|---------|------|------|------|
| 1 | Blade OAuth | 19000 | `http://<host>:19000` |
| 2 | Blade Hub（技能注册中心） | 8010 | `http://<host>:8010` |
| 3 | Blade Agent | 8020 | `http://<host>:8020` |
| 4 | Blade OS | 80 | `http://<host>` |
| 5 | LLM Gateway | 30000 | `http://<host>:30000` |
| 6 | Gitea | 30030 | `http://<host>:30030` |
| 7 | Mock Center | 30023 | `http://<host>:30023`（可选，仅演示/联调需要） |

## Docker Compose 配置要点

### Casdoor 认证服务

Blade OAuth 已替代早期的 Casdoor，作为平台统一认证服务，默认端口为 **19000**（见启动顺序表）。
下面的 Casdoor 容器配置仅用于需要兼容旧 Casdoor 接口或已有 Casdoor 数据的场景，
其宿主端口 `9000` 与 Blade OAuth 的 `19000` 是两套不同的端口，不要混用。
新部署请直接使用 Blade OAuth，并参照 [Blade OAuth 配置](../oauth/)。

```yaml
services:
  casdoor:
    image: registry.cn-beijing.aliyuncs.com/bladeai/blade-casdoor:latest
    restart: unless-stopped
    ports:
      - "9000:8000"
    volumes:
      - casdoor_data:/conf

volumes:
  casdoor_data:
```

### blade-agent 后端

blade-agent 的镜像里同时跑 nginx、Go 服务和 Python worker，入口脚本负责按顺序拉起它们：

| 层 | 监听 | 职责 |
|----|------|------|
| nginx | `8020`（对外） | 静态前端、Swagger 静态资源、把请求分发给 Go 或 Python |
| Go 服务 | `127.0.0.1:18021` | Socket.IO、会话运行时、`/config.json`、看板、终端与远程设备等网关类接口 |
| Python worker | `18020` 起，按 2 递增 | 业务接口（会话、技能、方案、管理端等） |

因此容器部署时不要再用旧的单进程启动命令。需要调 Python 并发时改 `BLADE_AGENT_PYTHON_WORKERS`（1–16），入口脚本会按数量推导端口并生成 nginx upstream。想脱离镜像手动跑 Python 时，`uv run uvicorn blade_agent.server.app:create_app --factory --port 8020` 仍然可用，但这样没有 Go 服务，网关类接口不完整。

关键配置：
- 不要使用 `--reload`，会导致 workspace 文件写入触发重启、断开 WebSocket
- 认证配置通过 `OAUTH_CONFIG_YAML_PATH` 指向 YAML 文件
- `BLADE_AGENT_HOST_DIR` 在容器部署时需设置为宿主机路径
- `BLADE_AGENT_INTERNAL_PORT` 与 `BLADE_AGENT_PORT` 必须不同，且不能是 `18021`

### 会话 runner

`2612.0.0` 起 runner 有独立镜像，与主镜像分开部署。主镜像把沙箱执行交给 runner，runner 再从 Blade Agent 拿到本次执行的节点地址与凭据，不需要配置集群级的 BSS 或路由凭据。升级时主镜像与 runner 镜像要一起换。

### LLM Gateway

```yaml
services:
  llm-gateway:
    image: ghcr.io/blade-hq/llm-gateway:latest
    ports:
      - "30000:30000"
    volumes:
      - ./config:/app/config
```

## 健康检查

| 服务 | 端点 | 预期响应 |
|------|------|----------|
| blade-agent | `GET /api/health` | `{"status": "ok"}` |
| blade-agent | `GET /healthz` | `{"status": "ok"}` |
| LLM Gateway | `GET /health` | `{"ok": true, "sources": [...]}` |
| Blade OAuth | `GET /api/health` | HTTP 200 |
| Casdoor（仅旧版兼容部署） | `GET /api/health` | HTTP 200 |

Docker Compose 健康检查示例：

```yaml
services:
  blade-agent:
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8020/api/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 15s
```

## 数据持久化

需要持久化的目录：

| 路径 | 说明 |
|------|------|
| `workspace/` | 会话文件、工作空间数据；技能快照也在会话目录的 `.agents/skills/` 下 |
| `casdoor_data` | Casdoor 配置和数据 |
| `config/config.yaml` | LLM Gateway 源配置（会被管理 API 回写） |

`agent_env/skills/` 这个宿主机级技能目录已经不存在：`2612.0.0` 起技能只从 Blade Hub 安装，快照跟着会话走。旧部署里指向它的 `SKILLS_PATH`、`BLADE_SKILL_PATHS` 需要删掉，否则服务会拒绝启动。

## 部署自检

部署完成后，按顺序检查各服务接口是否正常响应：

```bash
# 1. Blade OAuth
curl -f http://<host>:19000/api/health

# 2. Blade Hub（技能注册中心）
curl -f http://<host>:8010/api/health

# 3. Blade Agent
curl -f http://<host>:8020/api/health

# 4. Blade OS（前端静态资源）
curl -f http://<host>/

# 5. LLM Gateway
curl -f http://<host>:30000/health

# 6. Gitea
curl -f http://<host>:30030/

# 7. Mock Center
curl -f http://<host>:30023/health
```

如果某个服务返回非 200 状态码，检查对应容器日志：

```bash
docker compose logs <service-name> --tail 50
```

## 国内镜像

在国内服务器拉取镜像时，使用 `docker.1panel.live` 代理：

```bash
# 官方镜像加 library/ 前缀
docker pull docker.1panel.live/library/redis:7
docker pull docker.1panel.live/library/postgres:17

# 第三方镜像直接用组织名
docker pull docker.1panel.live/langfuse/langfuse:3
```
