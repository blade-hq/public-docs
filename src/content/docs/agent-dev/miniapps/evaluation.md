---
title: "任务评测"
description: 用同一份盘点数据测试不同模型和插件，读取任务文件并按统一规则评分。
---

想比较两个模型能否算对库存差额，可以让它们完成同一项任务，再检查输出文件里的数字。先固定输入、可用插件和评判规则，每次只改变一个条件。

## 约定输入和答案

> 笔记本 A 有 18 件，文件夹 B 有 7 件，目标各 20 件。请将需要补的数量写入工作区的 out/result.json，字段分别为 A、B、total，只写整数。

正确结果为 `{"A":2,"B":13,"total":15}`。先检查文件和字段，再验证数值。缺少文件或无法解析时，记录为本次任务未按要求交付，和计算错误分开统计。

## 为每组条件创建对话

用 `models.list` 读取模型目录，排除不可用的型号。此步骤需要 `llm` 权限。成员点击开始后，用[页面运行时](../runtime/)创建对话。

```js
async function startTest(model, message, requestId) {
  return miniapp.call("session.create", {
    model, message, plugins: [], request_id: requestId
  })
}
```

每组条件使用不同的请求编号，重试同一组时保留原编号。空数组表示本次不启用插件。要评估插件，先在清单顶层的 `plugins` 列出允许的插件标识，最多 16 个。创建对话时只能指定其中当前可用的插件。省略该参数会沿用成员的默认选择。

## 读取产物

等对话完成并回到空闲状态，在对话专属工作区中查找文件。路径使用相对路径。读取单个文件上限为 10 MiB，不支持共享目录。

```js
async function checkReport(session_id) {
  const { content } = await miniapp.call("session.readFile", {
    session_id, path: "out/result.json", encoding: "text"
  })
  const data = JSON.parse(content)
  return data?.A === 2 && data?.B === 13 && data?.total === 15
}
```

如果文件名不固定，可以先调用 `session.listFiles` 查看目录。上例在页面里比较三个数值即可，无需申请运行脚本的权限。

## 需要评分脚本时

多文件比对等任务可以把 Python 评分脚本放进包里，并在清单声明 `sessions.grade`。脚本在成员的对话沙盒中执行，可读取沙盒文件。只使用核对过的脚本。

```js
async function grade(session_id) {
  return miniapp.call("session.grade", {
    session_id, script: "grade/check.py", output: "out"
  })
}
```

脚本从 `--output` 取得待检查目录，从 `--private` 取得随包提供的评分素材目录，把 JSON 对象或数组写到 `--result` 指定的文件。运行时限 120 秒，结果最大 256 KiB。超时或沙盒不可用时先记录执行失败，不要把这类错误记作模型答错。
