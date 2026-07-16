# Overlayer 文档

Overlayer 是一个 Photoshop UXP 插件：读取当前文档选区，通过 Grsai、Kie.ai、OpenAI 或 Google 图像 API 生成结果，再把结果作为新图层和图层蒙版非破坏性地写回原文档。

## 当前文档

| 文档 | 内容 | 状态 |
| --- | --- | --- |
| [产品需求](./product-requirements.md) | 用户流程、MVP 范围、功能需求、验收标准 | Draft v0.1 |
| [技术设计](./technical-design.md) | UXP 架构、选区读取、网络调用、结果回写 | Draft v0.1 |
| [API 契约](./api-contract.md) | Grsai、Kie.ai、OpenAI 与 Google Provider Adapter 协议 | Draft v0.3 |
| [UI 设计](./ui-design.md) | React + Pico 审阅原型的视觉方向、状态与宽度 | Draft v0.1 |

## 已确定的基线

- 产品形态：Photoshop 常驻 UXP Panel。
- Photoshop 最低版本：26.0，本地 WebView 架构依赖 UXP 8.0；multipart FormData/Blob 同时满足供应商编辑接口需求。
- 前端：React + TypeScript。
- UI：基于 Pico CSS 源码建立项目内维护的 UXP 兼容组件集，不直接引入完整 Pico 运行包。
- 输入：当前选区边界内的文档合成像素，以及同一边界内的灰度选区蒙版。
- 输出：一个新像素图层，使用生成结果填充，并应用原始选区作为像素蒙版。
- 网络：Provider Base URL 由注册表固定，模型列表从当前 Provider 动态读取；开发 Manifest 因 Grsai 动态结果 CDN 暂时允许全部域名，正式包再收紧。
- Photoshop 修改：网络等待期间不持有 `executeAsModal`；仅在最终回写时短暂进入 modal scope。
- 安全：每个 Provider 的用户 API Key 分开保存在 UXP Secure Storage，不写入源码、日志或 WebView 状态。

## MVP 主流程

1. 用户在 Photoshop 中打开文档并创建选区。
2. 插件显示选区尺寸，用户输入 Prompt。
3. 插件读取选区范围内的合成像素和精确灰度蒙版。
4. 插件按当前 Provider 的协议上传数据并等待生成完成。
5. 插件验证原文档仍可安全写入。
6. 插件创建新像素图层，将结果放回原坐标，并应用原始选区蒙版。
7. 用户可通过 Photoshop 的图层、蒙版和历史记录继续编辑或撤销。

## 文档约定

- `MUST`：MVP 必须满足。
- `SHOULD`：强烈建议满足，除非实现验证表明代价过高。
- `MAY`：可选能力，不阻塞 MVP。
- 坐标使用 Photoshop 文档坐标；`left/top` 包含，`right/bottom` 不包含。

## 官方技术依据

- [Photoshop Selection API](https://developer.adobe.com/photoshop/uxp/ps_reference/classes/selection/)
- [Photoshop Imaging API](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/imaging)
- [UXP Fetch](https://developer.adobe.com/photoshop/uxp/2022/uxp-api/reference-js/global-members/data-transfers/fetch)
- [executeAsModal](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/executeasmodal)
- [UXP Manifest v5](https://developer.adobe.com/photoshop/uxp/2022/guides/uxp-guide/uxp-misc/manifest-v5/)
