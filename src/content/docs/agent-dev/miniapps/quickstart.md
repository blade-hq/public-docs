---
title: "开发第一个小程序"
description: 用两份文件做一个库存看板，从离线试算到上传、安装和验收。
---

先做一个能在浏览器里直接打开的看板，只用两条示例库存。这样可以先把计算规则做对，再接入真实数据。

## 准备两个文件

[下载库存看板 ZIP](../../../downloads/stock-board-1.0.0.zip)，解压后可以直接修改。也可以新建一个空目录，按下面的步骤写一个简化版。两种做法选一种即可。

在目录里创建 `miniapp.json`。这里把页面放在左侧导航，入口指向同一目录下的 `index.html`。

```json
{
  "kind": "miniapp",
  "name": "stock-board",
  "title": "库存看板",
  "version": "1.0.0",
  "permissions": [],
  "components": [{
    "id": "stock-board.page",
    "kind": "iframe",
    "title": "库存看板",
    "regions": ["nav"],
    "entry": "index.html"
  }]
}
```

创建 `index.html`。输入补货线后，页面会计算每种商品需要补多少。

```html
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>库存看板</title>
<h1>库存看板</h1>
<label>补货线 <input type="number" min="0" max="999" value="10" required> 件</label>
<p aria-live="polite"></p>
<script>
  const limit = document.querySelector('input')
  const output = document.querySelector('p')
  function refresh() {
    const target = limit.valueAsNumber
    output.textContent = limit.validity.valid
      ? '笔记本 A 需补 ' + Math.max(0, target - 18) +
        ' 件，文件夹 B 需补 ' + Math.max(0, target - 7) + ' 件。'
      : '请输入 0 到 999 之间的整数。'
  }
  limit.addEventListener('input', refresh)
  refresh()
</script>
</html>
```

## 先在浏览器里试算

打开 `index.html`，检查三组数字。补货线刚好等于库存时，该商品不需要补货。

| 补货线 | 笔记本 A（库存 18 件） | 文件夹 B（库存 7 件） |
| ---: | ---: | ---: |
| 10 | 0 | 3 |
| 20 | 2 | 13 |
| 7 | 0 | 0 |

## 安装到左侧导航

1. 选中这两个文件，压缩成一个 ZIP。打开 ZIP 时应直接看到清单和页面。
2. 在能力中心的「小程序」页上传并安装。如果已有同名小程序，先确认是否要更新。想并排保留两份时，同时修改包名和组件编号的前缀。
3. 回到智能助手，点击左侧「库存看板」。再试一次上表中的数字。

<img src="../../../images/extensions/sidebar.png" alt="左侧导航的小程序分组和库存看板入口">

想改成全屏看板，继续看[页面入口](../structure/)。想给它加上「生成建议」，看[模型调用与数据记录](../records/)。
