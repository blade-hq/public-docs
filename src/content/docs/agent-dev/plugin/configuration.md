---
title: "用户配置与账号认证"
description: 为插件声明个人配置，在调用时读取用户填写的信息，处理缺失配置与登录过期。
---

库存演示用固定数据，不需要业务账号。接入真实系统时，如果每个人能看的仓库不同，应让用户在插件的配置弹窗里填写自己的信息。业务系统仍需检查这个账号的访问权限。

## 在 BA 里找到配置入口

安装[业务数据完整版](../overview/#试用完整版)后，回到 Blade 智能助手（BA），先发一条消息。点输入框左下角的加号，打开「连接器」，在「插件」下找到「业务数据」，点「填写配置」。

<a href="../../../images/extensions/configentry.png" aria-label="查看原图，BA 对话中的连接器菜单和业务数据插件的填写配置入口"><img src="../../../images/extensions/configentry.png" alt="BA 对话中的连接器菜单和业务数据插件的填写配置入口"></a>

在弹窗中填写公开示例值 `demo-token`，默认数据集选择 `sales`，点「保存」。这个示例只使用本地数据，请勿填写真实凭据。

<a href="../../../images/extensions/config.png" aria-label="查看原图，BA 对话上方打开业务数据配置窗口，包含演示令牌、默认数据集和保存按钮"><img src="../../../images/extensions/config.png" alt="BA 对话上方打开业务数据配置窗口，包含演示令牌、默认数据集和保存按钮"></a>

## 声明配置表单

[完整示例](../overview/#试用完整版)用两个字段演示配置过程。在 `plugin.json` 的 `extensions["cn.com.bladeai.agent"]` 对象里加入以下属性，保留原有显示名称。

```json
{
  "config": {
    "schema": "./cn.com.bladeai.agent/config.schema.json",
    "fields": {
      "token": {"scope": "personal", "secret": true},
      "default_dataset": {"scope": "personal", "secret": false}
    }
  }
}
```

在包内创建 `cn.com.bladeai.agent/config.schema.json`，说明表单要展示的内容。

```json
{
  "type": "object",
  "properties": {
    "token": {"type": "string", "title": "演示令牌", "minLength": 1},
    "default_dataset": {"type": "string", "title": "默认数据集", "enum": ["sales", "inventory"]}
  },
  "required": ["token", "default_dataset"]
}
```

两处字段名要一一对应。每个字段都要声明 `secret`，个人字段不写 `env`。握手和列出工具时不要要求已经登录。

## 读取用户配置

工具调用时从 `params._meta["cn.com.bladeai.agent/credentials"]` 读取当前用户的配置。用示例中的 FastMCP 时，可在工具函数里通过 `Context` 取得它。

```python
from mcp.server.fastmcp import Context

def read_config(ctx: Context):
    meta = ctx.request_context.meta
    fields = (meta.model_extra or {}).get("cn.com.bladeai.agent/credentials") if meta else None
    if not isinstance(fields, dict) or not fields.get("token"):
        raise ValueError("请先填写插件配置")
    return fields
```

只在处理本次请求时使用这些字段。不要把配置写入代码、日志、工具结果或交互卡片。演示包只校验公开示例值，接入真实服务时由服务端验证身份。

## 验证填写和更新

1. 发一条消息进入对话，打开「加号 → 连接器 → 插件」，点「填写配置」或「未登录」，按提示保存。
2. 询问「用默认数据集做汇总」。默认选销售时应返回 2000。
3. 点「更新配置」，把默认值换成库存，再问一次，结果应为 25 件。

登录失效时，工具应返回 `isError: true`，在结果的 `_meta["cn.com.bladeai.agent/auth"]` 中报告 `{"status":"login_required"}`，提示用户重新登录。查询失败时不要把结果当成零库存。
