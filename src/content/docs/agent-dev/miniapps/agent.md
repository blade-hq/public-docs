---
title: "智能体对话与事件"
description: 从页面发起智能体任务，用请求编号找回结果，处理重复提交和外部事件。
---

写一句交接说明可以直接调用模型。如果还要比对两次盘点、找出异常并整理成报告，就需要把材料和要求一起交给智能体。页面负责收集输入、显示进度和读取结果。

## 从看板打开 BA 对话

[智能盘点示例包](../../../downloads/stock-assistant-1.0.0.zip)里有两个相邻的操作。点「生成建议」调用 `llm.complete`，文字直接显示在页面里。点「请 BA 分析差异」则调用 `session.create`，由 Blade 智能助手（BA）接手，用户可以在对话里补充单据。

打开包内的 `index.html`，搜索 `analyze.onclick` 和 `view.onclick`，可以看到按钮怎样交接任务。

| 操作 | 小程序发给 BA 的内容 | 如何核对 |
| --- | --- | --- |
| 请 BA 分析差异 | 用 `request_id` 标识本次请求，在 `message` 里写明上次 12 件、本次 7 件和核对要求 | 收到 `session_id` 后显示「查看 BA 对话」。这时任务可能还在执行 |
| 查看 BA 对话 | 调用 `session.open`，传入上一步返回的 `session_id` | 在打开的对话里确认减少了 5 件，补充领用 3 件的单据后，还应有 2 件待核实 |

<a href="../../../images/extensions/result.png" aria-label="查看原图，BA 接收看板发来的数据，指出差异并生成给仓管员的追问"><img src="../../../images/extensions/result.png" alt="BA 接收看板发来的数据，指出差异并生成给仓管员的追问"></a>

示例只在当前页面保留请求编号和对话编号。同一页面提交失败时，重试沿用原请求编号。刷新后可在 BA 左侧的对话列表展开「智能盘点」，找回任务。若希望在看板里长期跟踪进度，可按业务批次保存这两个编号。

## 让 BA 把结论写回看板

要让看板显示分析结果，在[小程序清单](../structure/)中加入下面的字段。已有其他集合时，把 `reports` 追加到原数组。请把 `persona.md` 和页面一起放进包里。

```json
{
  "persona": "persona.md",
  "collections": [{
    "name": "reports",
    "title": "盘点分析",
    "fields": {"request_id": "string", "summary": "string"}
  }]
}
```

在 `persona.md` 里写清楚智能体怎样交付。例如：

> 你负责分析库存差异。只根据本次提供的资料计算变化，原因没有依据时标为「待核实」。完成后使用 reports 集合的 miniapp_records_upsert 工具，把任务编号原样写入 request_id，把结论写入 summary。

这份工作说明只作用于小程序自己的对话。普通对话不会自动采用它。

## 点击按钮后发起任务

下面的函数使用[页面运行时](../runtime/)。为每次新任务生成一个唯一编号，保存在页面状态里。重试同一任务时沿用原编号，避免产生重复对话。

```js
async function analyze(requestId) {
  await miniapp.call("records.subscribe", { collection: "reports" })
  const { session_id } = await miniapp.call("session.create", {
    request_id: requestId,
    title: "盘点差异",
    message: "任务编号 " + requestId + "。文件夹上次有 12 件，本次有 7 件，请分析变化并写回记录。"
  })
  return session_id
}

async function readReport(requestId) {
  const { items } = await miniapp.call("records.list", {
    collection: "reports", filter: { request_id: requestId }
  })
  return items[0]?.data.summary
}
```

例如输入上次 12 件、本次 7 件，结果应说明减少 5 件。材料里没有领用单，不能直接判断是哪个部门领走的。

## 等待和找回结果

1. 在调用 `analyze` 前，用 `miniapp.on("blade:pack:records_changed", 回调函数)` 监听变化。收到 `reports` 集合的通知时，用当前编号调用 `readReport`。
2. 保存返回的 `session_id`。用户点「查看进度」时调用 `session.status`。若状态是 `waiting_input`，可用 `session.open` 打开本次对话，补充材料。
3. 页面重新打开或错过通知时，用原编号重新查询。对话结束只代表这一轮执行结束，仍要检查是否真的写入了报告。

`session.*` 只能操作这个小程序拥有的对话。页面需要自己改写记录时，还要声明 `records.write`。

## 由事件触发任务

比如库存系统推送盘点完成的消息，需要把同一仓库的消息交到同一个对话。可以在清单中增加触发器。

```json
{
  "triggers": [{
    "id": "counted",
    "on": "event:counted",
    "function": "fn/route.js",
    "deliver": {"missing": "create", "busy": "queue", "session_title": "盘点 · {warehouse}"}
  }],
  "limits": {"daily_wakeups": 10, "consecutive_event_turns": 3}
}
```

在包内创建 `fn/route.js`。示例只接收指定仓库、编号格式正确的事件，其他消息不会启动任务。

```js
export default function ({ event }) {
  const p = event.payload
  if (p?.warehouse !== "office" || typeof p.id !== "string" ||
      !/^[a-z0-9-]{1,48}$/.test(p.id)) return { match: false }
  return {
    match: true, tag: "stock:office", vars: { warehouse: "办公用品仓库" },
    message: "盘点完成，批次 " + p.id + "。请提醒我核对盘点表。"
  }
}
```

触发函数同步执行，不能联网或读取文件。相同 `tag` 复用对话，上例在没有对话时新建，忙时排队。页面可用 `events.emit` 发送事件，外部系统可通过 Webhook 推送。同一事件重试应使用相同的 `dedupe_key`。请限制每日唤醒和连续触发次数，避免重复消耗额度。

需要核对输出文件或比较模型表现，见[任务评测](../evaluation/)。
