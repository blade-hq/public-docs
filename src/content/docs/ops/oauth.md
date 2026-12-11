---
title: "Blade OAuth 配置"
description: Blade OAuth 配置的配置、使用步骤、接口行为和排查说明。
---

Blade OAuth 是平台的统一认证服务，运行在 `http://<host>:19000`，管理后台地址为 `http://<host>:19000/admin`。

## 认证方案

Blade OAuth 替代了早期的 Casdoor 方案，提供更轻量的认证能力。所有平台服务（Blade Agent、Blade OS、Skill Registry 等）均通过 Blade OAuth 完成用户认证和鉴权。

`2612.0.0` 起权限判定走通用 RBAC：新增内置 `all` 主体，浏览器等原来按功能组判定的能力收口成 RBAC 动作，旧的 FeatureGroup 已删除。自定义了功能组的部署需要重新映射成角色和动作。

## 登录策略

`2612.0.0` 起，密码验证码、单浏览器登录和手机号自助注册都由超级管理员在「OAuth 配置 → 登录策略」管理，不再由部署配置固定。

- **密码登录验证码**：静态配置 `server.login_captcha` 已移除。升级后首次启动会把原值导入后台设置，之后改后台；开启后，需要密码登录的自动化脚本要么用服务凭据或 PAT，要么用 BO 公钥加密口令，并在持有管理资格账号时显式传 `admin_login: true`。
- **单浏览器登录**：可以按 BA、BH、BOS 分别开启，全新安装默认关闭。开启后同一账号只保留最近一次浏览器登录，被接替的授权码、续期与产品 SSO 立即失效；PAT、客户端凭据和独立网关的会话不受影响。每次开启都会让已参与的产品重新认证。
- **手机号自助注册与登录**：后台可开关。启用前先确认手机号与已有账号的重复判定规则符合预期。

### 从 2610 升级单浏览器登录

如果 2610 已经用过这项能力，务必在**所有 BO 实例首次启动前**完成两件事，顺序不能反：

1. 给 LLM 网关注册独立 OAuth 客户端，切换它的客户端 ID、密钥和已登记回调；BA、BH、BOS 与网关分别设置访问与续期 Cookie 名（Python 与 Go SDK 对应 `cookie.name`、`cookie.refresh_name`）。同一主机不同端口的部署也要分名。
2. 在 BO 静态配置里用 `server.product_browser_callbacks` 按客户端 ID 列出三款产品的完整回调 URL（含协议、端口和路径），每个 URL 仍要通过该 OAuth 应用自身的回调校验。

未登记时策略不会自动开启，日志会给出提示，登记后重启恢复。开启后旧 `blade-os` 用户凭据会重新认证。

## 服务间凭据

`2612.0.0` 调整了服务间 Key 的授权范围：

- `hub_key` 除 `memberships:read` 外，还需要 `authorization:check` 和 `authorization:publish:hub`，用于 Blade Hub 登记和判定授权资源。目标应用还没创建时可以先注册 Key，下次启动补上应用绑定与 scope。
- `service_keys` 新增 `app_client_id`，资源点登记要求 Key 绑定到具体应用；新增范围包括 `capabilities:read`、`authorization:check`、`authorization:publish:gateway`。

## SSO 免登配置

Blade OAuth 支持与企业现有 SSO 系统对接，实现免登录访问。在管理后台的 SSO 配置页面中，设置企业 SSO 的回调地址和参数即可完成对接。

## PAT signing_secret 配置

Personal Access Token（PAT）用于 API 调用的身份认证。需要在 Blade OAuth 配置中设置 `signing_secret`，用于签发和校验 PAT：

```yaml
pat:
  signing_secret: <your-secret-key>
```

`signing_secret` 必须是足够长的随机字符串，生产环境中请使用安全的随机生成器生成。

## 默认账号

:::danger 生产环境必须修改默认密码
以下默认账号仅用于早期镜像的初始部署和测试，生产环境部署后必须立即修改密码。
:::

`v2610.0.0-beta.1` 起，首个登录用户不再自动成为管理员，新版镜像中也可能不再预置这些账号。
此时请以 [快速开始 · 获取账号](../guide/getting-started/#获取账号) 的方式，由现有管理员在
Blade OAuth 管理端确认并分配管理员权限，或向环境管理员索取账号。

| 账号类型 | 用户名 | 默认密码 | 用途 |
|---------|--------|---------|------|
| 管理员 | `admin` | `admin123` | Blade OAuth 管理后台 |
| OS 管理员 | `osadmin` | `osadmin123` | Blade OS 系统管理 |
