# Overlayer UI Prototype

Overlayer 的唯一 UI 源码。它在浏览器中由 Mock Bridge 驱动，构建后原样运行在 Photoshop UXP 的本地 WebView 中。

## 审阅重点

- 在顶部切换生成、任务、历史页面。
- 切换 300px、340px、400px 三种面板宽度。
- 分别切换 GPT Image 2 与 Banana Edit，审阅模型能力说明。
- 展开生成参数，审阅动态分辨率、Auto/手动输出比例和 Timeout。
- 点击“加入生成队列”查看新任务自动推进并回传。
- 在历史中复用 Prompt、模型、输出分辨率和 Timeout。
- 点击设置审阅 API、Token 和默认 Timeout。

## 本地启动

```powershell
npm install
npm run dev
```

在工作区根目录生成固定尺寸审阅图：

```powershell
npm run ui:capture
```

输出位于 `artifacts/ui-review/`。浏览器 UI 不直接引用 `photoshop` 或 `uxp`；真实能力统一通过 `src/bridge.js` 的消息接口调用。
