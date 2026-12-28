---
title: "模型调用与数据记录"
description: 在用户点击后生成交接说明，保存个人记录，处理重复写入与数据刷新。
---

[智能盘点](../../../guide/miniapps/)把计算、生成和保存分成三步。先用代码计算差额，再让模型组织语言，最后由用户决定是否保存。这样即使模型暂时不可用，盘点仍能继续。

## 声明模型和记录权限

在清单顶层加入以下字段。每个集合可以看成小程序自己的一张表，不同成员的记录相互隔离。

```json
{
  "permissions": ["llm", "records.write"],
  "collections": [
    {"name": "notes", "title": "盘点记录", "fields": {"text": "string"}}
  ]
}
```

字段支持 `string`、`number`、`boolean`、`date` 和 `datetime`。记录采用平铺字段。日期例如 `2026-12-28`，日期时间要带时区。

## 点击后生成建议

以下代码使用[小程序运行时](../runtime/)。把函数绑定到「生成建议」按钮，点击时传入页面已经算好的明细。调用模型会消耗额度，不要在加载时自动执行。

```js
async function suggest(summary) {
  const result = await miniapp.call("llm.complete", {
    messages: [{ role: "user", content: "按缺口从大到小写一段交接说明：" + summary }]
  })
  const text = result.choices?.[0]?.message?.content
  if (typeof text !== "string" || !text.trim()) throw new Error("没有生成有效建议")
  return text.trim()
}
```

例如传入「笔记本缺 2 件，文件夹缺 13 件」。核对返回内容是否先提到文件夹、两项相加是否为 15 件。用户修改补货线后，应清除旧建议，等重新生成再允许保存。

## 保存和重新读取

```js
async function saveNote(text) {
  return miniapp.call("records.upsert", { collection: "notes", data: { text } })
}

async function latestNotes() {
  const { items } = await miniapp.call("records.list", {
    collection: "notes", limit: 5,
    order: { field: "updated_at", direction: "desc" }
  })
  return items.map(item => item.data.text)
}
```

点击「保存记录」后等待 `saveNote` 成功，再用 `latestNotes` 更新列表。重新打开页面时直接读取列表。读取本小程序已声明的集合无需额外的写入权限。

- 不传 `id` 会新增一条记录。传已有 `id` 会整条替换，未提交的字段不会保留。
- 保存期间禁用按钮。遇到超时，先重新查询，避免重复新增。
- 单条记录的 `data` 最大 128 KiB。列表默认每页 100 条，最多 200 条，更多数据用 `offset` 分页。

如果结果由智能体稍后写回，请继续看[智能体对话与事件](../agent/)。
