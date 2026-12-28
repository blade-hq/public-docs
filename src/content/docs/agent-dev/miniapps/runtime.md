---
title: "页面运行与 SDK"
description: 区分浏览器原生能力和平台接口，等待页面就绪，处理权限、超时与预览状态。
---

## 页面怎样和 Blade 协作

页面在隔离的浏览器窗口里运行。绘制图表、计算差额、选择文件都可以直接用浏览器功能。需要调用模型或查看业务数据时，页面把请求交给 Blade。Blade 根据当前成员、安装包和授权范围检查请求，再返回结果。

| 需要的能力 | 建议做法 |
| --- | --- |
| 读包内数据、画图表、导出文件 | 使用相对路径、浏览器绘图和下载功能 |
| 保留筛选条件 | 接入运行时后使用 `localStorage`，每人每个小程序最多 64 KiB。只在当前页面使用的偏好放 `sessionStorage` |
| 保存需要反复查看的业务数据 | 使用[记录集合](../records/)，等待保存成功再提示用户 |
| 调用模型、发起对话、读取连接器 | 使用运行时提供的 `miniapp.call` |
| 访问业务服务 | 使用[连接器或已声明的外部地址](../permissions/)，页面不能直接读取登录信息 |

## 等运行时就绪

在对话里请小程序开发助手把随附的 `miniapp-runtime.js` 内联到入口 HTML，放在第一个业务脚本之前。运行时会提供 `window.miniapp`。本章及后续章节的 JavaScript 片段在这个环境里执行，带有顶层 `await` 的代码请放在模块脚本中。

```js
const ready = await miniapp.ready
const canGenerate = ready.methods?.includes("llm.complete")
  && ready.permissions?.includes("llm")
if (canGenerate) {
  const { models, unavailableModelIds = [] } = await miniapp.call("models.list")
  const available = models.filter(model => !unavailableModelIds.includes(model.id))
  console.log(available.length)
}
```

方法存在只说明当前环境认识它，授权和实际可用性还要分别检查。用到页面偏好的应用应在就绪后再用 `await import("./app.js")` 加载主模块，避免在偏好恢复前读到默认值。

## 不使用运行时的页面

[智能盘点源码](../../../downloads/stock-assistant-1.0.0.zip)展示了直接发送消息的写法，不依赖额外的脚本。打开 `index.html`，搜索 `MessageChannel` 和 `function call` 可以找到相应实现。

1. 页面创建独立的消息通道，向父窗口发送 `blade:pack:hello` 并移交一个端口。
2. 收到 `blade:pack:ready` 后检查可用能力。通过端口发送 `blade:pack:request`，携带唯一的 `id`、方法名 `method` 和参数 `params`。
3. 收到 `blade:pack:response`，根据同一个 `id` 匹配请求。成功读取 `result`，失败读取 `error` 和 `error_code`。超时后清理等待中的请求。

直接发送消息的示例使用自定义的 `call`，没有安装 `window.miniapp`。要照用后续章节的 SDK 写法，请先接入运行时，避免重复建立通道。

## 预览、取消与重试

从对话文件预览里打开页面可以检查布局。预览没有业务授权，模型、记录或连接器调用要等安装后验证。未授权时保留可用的计算和浏览功能。

运行时支持把 `AbortController` 的 `signal` 作为 `miniapp.call` 的第三个参数。取消等待后，外部写入可能已经完成。先核对原系统或记录，再决定是否重试。更多情况见[排错表](../publish/#常见问题)。
