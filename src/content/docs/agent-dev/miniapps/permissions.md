---
title: "权限与外部服务"
description: 按需申请权限，限制连接器可调用的操作，区分外部地址、成员身份和内网访问。
---

先列出页面上每个按钮会做什么，再决定它需要的权限。改补货线只需本地计算，点「生成建议」才需要模型，点「保存记录」才需要写入数据。

## 选择所需权限

| 清单中的权限 | 用途 |
| --- | --- |
| `me.read` | 读取当前成员的标识、显示名称和头像 |
| `sessions.read` | 读取当前成员的对话列表 |
| `market.read` | 查询技能市场和已安装的技能 |
| `llm` | 获取可用模型或调用模型 |
| `records.write` | 写入或删除本人在这个小程序中的记录 |
| `connectors` | 以成员身份调用已连接的业务系统 |
| `http` | 由 Blade 代为访问清单声明的外部地址 |
| `identity` | 让指定的外部服务识别当前成员，配合 `http` 使用 |
| `sessions.grade` | 在小程序对话的沙盒中运行包内评分脚本 |

## 只开放一项库存查询

先按[连接器手册](../../../guide/connectors/)完成连接。假设[库存系统的连接器](../../connector/operations/)名为 `connector.personal.warehouse`，查询工具名为 `query_stock`，在清单顶层增加以下字段。请使用实际名称，并保留已有的其他必要权限。

```json
{
  "permissions": ["connectors"],
  "connectors": [
    {"name": "connector.personal.warehouse", "tools": ["query_stock"]}
  ]
}
```

声明了 `connectors` 权限却省略顶层同名列表，会允许访问所有已连接的连接器。指定了连接器却省略 `tools` 会允许它的全部操作。只读页面应明确列出查询工具，不能用空的 `tools` 数组代替。

接入[页面运行时](../runtime/)后，在查询按钮中调用下面的函数。示例假定查询参数叫 `product`，接入其他服务时按工具的 `input_schema` 调整。

```js
async function queryStock(product) {
  const name = "connector.personal.warehouse"
  const { connectors } = await miniapp.call("connectors.list")
  const service = connectors.find(item => item.name === name)
  if (service?.connection.status !== "connected") throw new Error("请先连接库存系统")
  const { tools } = await miniapp.call("connectors.tools", { name })
  const tool = tools.find(item => item.name === "query_stock")
  if (!tool) throw new Error("当前连接器没有开放库存查询")
  const result = await miniapp.call("connectors.run", {
    name, server: tool.server, tool: tool.name, arguments: { product }
  })
  if (result.is_error) throw new Error("库存系统未完成查询")
  return result.program_value ?? result.output
}
```

调用方还要捕获未授权、超时和连接失效等异常。先核对返回字段再渲染。查不到、查失败和库存为零是三种情况。遇到同名工具时要按服务名和工具名一起选择。

## 直接访问已有服务

只有固定接口、没有连接器时，可以在清单中限制地址和请求方式。下面的片段只允许读取一个示例地址。

```json
{
  "permissions": ["http"],
  "http": [{"url": "https://example.com/api/stock", "methods": ["GET"]}]
}
```

把示例地址替换成自己的服务。接入运行时后使用 `fetch`，匹配规则的请求由 Blade 代发。检查 `response.ok` 再处理结果。包内文件可以被下载查看，不要把密钥放进代码或清单。

- **服务要识别当前成员**，还要申请 `identity`，在对应地址规则中填写 `identity`，值为目标服务的 Blade OAuth 客户端标识。目标服务须获准换票，成员确认后由平台代办。页面不会拿到登录令牌。
- **服务在内网**，能力中心托管的小程序还需要所属组织在「内网地址」放行完整地址规则。即使请求不带成员身份也要检查。

建议用一次允许的查询和一次未获授权的查询核对边界，确保失败时页面不显示旧数据。更新权限时见[发布与重新确认](../publish/)。
