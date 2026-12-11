---
title: "技能注册中心"
description: 技能注册中心的配置、使用步骤、接口行为和排查说明。
---

技能注册中心（Skill Registry）是 Blade Agent 的技能管理服务，提供技能的注册、搜索、版本管理和分发能力。它与 Blade Hub 是同一个服务，默认端口 8010。

`2612.0.0` 起它是 Blade Agent 获取技能的**唯一来源**：本地目录注入（`BLADE_SKILL_PATHS`、`SKILLS_PATH`）已退役，非空值会让 Blade Agent 拒绝启动。部署时用 `BLADE_SERVICE_HUB_URL` 指向它，未配置即视为没有技能源。

## 访问方式

- **能力中心 Web UI**：`http://<host>:8010`，提供可视化的技能浏览、搜索和管理界面
- **REST API**：`http://<host>:8010/api/...`，提供编程接口

## 搜索机制

注册中心默认使用 **BM25**（jieba 分词）进行全文搜索，可选启用 **Embedding** 语义搜索：

1. BM25 和 Embedding 分别对全部技能全量打分
2. 如指定候选集（`candidates`），先过滤到候选集内
3. 各自在候选集内做 min-max 归一化到 [0, 1]
4. 加权合并：`score = bm25_weight x bm25 + embedding_weight x embedding`
5. 按合并分数降序取 top_k 返回

Embedding 支持三种模式：

| 模式 | 说明 |
|------|------|
| `none` | 纯 BM25，默认模式，无需额外依赖 |
| `local` | 本地模型（默认 `BAAI/bge-small-zh-v1.5`） |
| `openai` | OpenAI 兼容 API |

## 组织与命名空间

技能通过 `org/skill_name` 的命名空间进行隔离。每个组织拥有独立的技能目录：

```
data/
├── org_a/
│   └── skills/
│       ├── skill-foo/
│       │   ├── metadata.json
│       │   └── versions/
│       │       └── 1.0.0/
│       │           └── SKILL.md
│       └── skill-bar/
└── org_b/
    └── skills/
```

在 Solution 的 `imported_skills` 中引用全局技能时，使用完整的 `org/skill_name` 格式。

## API 接口

所有接口基础路径为 `http://<host>:8010`。

| 接口 | 说明 |
|------|------|
| `GET /skills?limit=100&offset=0&org=xxx` | 列出技能（支持分页和组织过滤） |
| `GET /skills/search?q=关键词&limit=10` | 搜索技能 |
| `GET /skills/search?q=关键词&candidates=id1&candidates=id2` | 在候选集内搜索 |
| `GET /skills/orgs` | 列出所有组织 |
| `GET /skills/{org}/{name}` | 获取技能详情 |
| `GET /skills/{org}/{name}/versions` | 列出版本 |
| `GET /skills/{org}/{name}/versions/{version}` | 获取指定版本详情 |
| `PUT /skills/{org}/{name}/release` | 设置 release 版本 |
| `GET /skills/{org}/{name}/files` | 列出文件 |
| `GET /skills/{org}/{name}/files/{path}` | 读取文件内容 |
| `GET /skills/{org}/{name}/download` | 下载技能（zip） |

## 组织协作与审计

`2612.0.0` 的技能治理落到了注册中心侧，管理入口也从「Skill 商店」移到侧栏「Skill 管理」：

- 技能归属按 owner 记录，可以在同公司同事之间转让；组织管理员可代行，写审计。
- 支持把公司技能分享到 Team 或全公司，分享范围可以设「可写」；撤销分享按 owner 表判定。
- 组织管理员可以在列表页进入「审计」，查看本公司技能的新建、分享、转让、删除和被拒操作。
- 平台管理员可切换渠道管理精选，公司管理员可以维护公司预装列表；删除的技能进归档区，保留 30 天后真正删除。
- 列表支持按页签由服务端筛选（个人 / 精选 / 组织），大量技能的组织不再依赖前端过滤。
