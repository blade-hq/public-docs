---
title: "连接验证与业务操作"
description: 核对个人连接器的文件、认证状态与可调用操作，区分未登录、查询失败和空结果。
---

一个库存连接器要分别回答两个问题。第一，当前用户能否访问库存系统？第二，这个账号可以查哪些商品？把认证和业务查询分开，才能在登录过期时提醒用户重新连接。

## 检查生成的文件

对话生成的个人连接器保存在用户沙盒的 `$HOME/.blade/connectors/<name>/`。以使用 Python 的 `warehouse` 为例。

| 文件 | 检查内容 |
| --- | --- |
| `plugin.json` | `name` 为 `warehouse`，与目录名一致。声明连接、验证和对外提供的操作 |
| `mcp.json` | 声明工具服务及启动方式。下例的服务名为 `business` |
| `server.py` | 实现连接和查询，业务参数里不接收用户密码 |
| `config.schema.json` | 需要个人填写配置时提供。无需表单时可省略对应配置 |

在 `plugin.json` 的 `extensions["cn.com.bladeai.agent"]` 下，连接器部分可以这样写。下面是清单片段，需要与实际工具名称对应。

```json
{
  "connector": {
    "lifecycle": {
      "connect": {"server": "business", "tool": "connection_connect"},
      "verify": {"server": "business", "tool": "connection_verify"}
    },
    "operations": [{"server": "business", "tool": "query_stock"}]
  }
}
```

`connect` 在用户确认时建立连接。`verify` 应实际验证受保护的查询能否访问，不能只看登录页是否能打开。两者成功时在 `structuredContent.status` 返回 `connected`。只有列入 `operations` 的业务操作才交给使用方。上例只提供查询。

## 处理配置和失败

个人配置由平台在工具调用时通过 `params._meta["cn.com.bladeai.agent/credentials"]` 提供。需要保持登录时，用同一命名空间下的 `connection_state` 传递私有状态。不要把它们写进工具参数、日志或返回给助手的正文。

| 测试 | 预期 |
| --- | --- |
| 查已知商品，再换一个仓库 | 返回的数据随仓库改变，包含数量和单位 |
| 查不存在的商品 | 查询成功且结果为空，和真实的 0 件库存有区别 |
| 登录已过期 | 返回 `isError: true`，并在 `_meta["cn.com.bladeai.agent/auth"]` 传入 `{"status":"login_required"}` |
| 目标系统拒绝访问或超时 | 说明失败原因，不把它当成空列表，也不自动重复写操作 |

## 在小程序里复用

清单里写短名 `warehouse`，个人连接器的完整名称为 `connector.personal.warehouse`。以 `connectors.list` 返回的名称为准。小程序还要[限制可调用的工具](../../miniapps/permissions/#只开放一项库存查询)，并根据 `connectors.tools` 返回的参数说明发起查询。
