# Overlayer 技术设计

- 文档版本：Draft v0.1
- 日期：2026-07-13
- 对应需求：[产品需求文档](./product-requirements.md)

## 0. v0.4 实现状态

当前插件已按 WebView/UXP Host 分层落地：React/Pico 只负责 UI；v2 消息桥负责握手、重连和类型化动作；UXP Host 分为 Photoshop Adapter、资源句柄、API Client 与 Task Manager。像素和蒙版保留在 Host 的 `uxp://file/...` 资源中，不经过 `postMessage`。

当前任务路径已接入四个 Provider Adapter：Grsai 保留原有异步协议；Kie.ai 使用临时文件上传与 Market Jobs 任务；OpenAI 使用 Images Edit multipart 请求并上传反相透明选区蒙版；Google 使用 Gemini Interactions 后台任务与 Base64 图片输入。四个 Adapter 都归一化到同一任务状态和图片结果，再进入 RGBA 解码 → 新像素图层 → 原选区蒙版的公共链路。无 API Key 时明确报错，不使用本地回环兜底。当前不实现历史结果图片保留。

## 1. 技术目标

建立一个边界清晰、可替换模型供应商的 Photoshop UXP 插件：React/Pico 负责交互，Photoshop Adapter 负责读取与写入，Provider Adapter 负责图像编码、供应商协议映射、轮询与结果解码。

核心原则：

- React 组件不直接调用 `photoshop` 或 `batchPlay`。
- 供应商调用只允许出现在 Host 的 Provider/API Adapter 中，React WebView 不接触凭据和图像字节。
- 网络生成期间不进入 Photoshop modal scope。
- 直到结果完整下载并验证前，不修改文档。
- 所有写回动作集中在一个可撤销事务中。

## 2. 总体架构

```mermaid
flowchart LR
    UI["React + Pico UXP UI"] --> Controller["Generation Controller"]
    Controller --> Capture["Selection Capture"]
    Capture --> PSRead["Photoshop Imaging / Selection API"]
    Controller --> Client["Overlayer API Client"]
    Client --> Registry["Provider Registry"]
    Registry --> Grsai["Grsai Adapter"]
    Registry --> OpenAI["OpenAI Images Adapter"]
    Registry --> Google["Google Interactions Adapter"]
    Registry --> Kie["Kie.ai Market Adapter"]
    Controller --> Writer["Photoshop Result Writer"]
    Writer --> PSWrite["executeAsModal + Imaging / batchPlay"]
```

## 3. 建议目录结构

```text
src/
├─ app/
│  ├─ App.tsx
│  └─ generation-controller.ts
├─ tasks/
│  ├─ task-store.ts
│  ├─ task-runner.ts
│  └─ writeback-queue.ts
├─ history/
│  ├─ history-store.ts
│  └─ result-cache.ts
├─ ui/
│  ├─ primitives/
│  ├─ components/
│  └─ styles/
├─ domain/
│  ├─ generation.ts
│  ├─ selection-snapshot.ts
│  └─ errors.ts
├─ photoshop/
│  ├─ context-reader.ts
│  ├─ selection-capture.ts
│  ├─ result-writer.ts
│  ├─ history.ts
│  └─ descriptors/
├─ api/
│  ├─ client.ts
│  ├─ contracts.ts
│  └─ polling.ts
├─ storage/
│  ├─ settings.ts
│  └─ credentials.ts
└─ plugin/
   └─ panel-entrypoint.ts
```

## 4. 状态模型

每个生成任务使用独立显式状态机，Task Store 聚合全部任务；切换页面或关闭面板不能中断后台轮询。

```text
no-document
    ↓
no-selection
    ↓
ready → capturing → uploading → queued → generating → downloading → validating
            ↓           ↓          ↓          ↓            ↓            ↓
          failed      failed    cancelled    failed       failed       failed
                                                                        ↓
                                                       ready-to-insert → inserting → succeeded
                                                              ↓             ↓
                                                           expired        failed
```

每次任务具有唯一 `localTaskId`。任何异步回调更新状态前必须确认任务仍存在且状态转换合法。插件不暴露远程任务并行限制，生成调度由服务端负责；Photoshop 写回通过单独队列串行执行。

## 5. 选区捕获设计

### 5.1 前置校验

1. 获取 `app.activeDocument`。
2. 读取 `document.selection.bounds`；为 `null` 时返回 `NO_SELECTION`。
3. 将选区边界与画布边界求交集。
4. 记录：
   - `documentId`
   - 画布宽高
   - 裁剪前和裁剪后的选区边界
   - 活动图层 ID 及其父级锚点
   - Prompt 和任务 ID

Photoshop 25.0 提供 `Document.selection`，选区可能超出画布且能包含 8 位透明选择值。参考 [Selection API](https://developer.adobe.com/photoshop/uxp/ps_reference/classes/selection/)。

### 5.2 像素捕获

使用 `imaging.getPixels`：

- 不传 `layerID`，获取文档可见合成结果。
- `sourceBounds` 使用裁剪后的有效选区矩形。
- 请求 `colorSpace: "RGB"`。
- 请求 `colorProfile: "sRGB IEC61966-2.1"`。
- 请求 `componentSize: 8`。
- 保留返回的 3/4 通道信息。

使用 `imaging.getSelection` 获取相同范围内的单通道灰度蒙版。该 API 能保留非矩形、羽化和抗锯齿选择值。参考 [Imaging API](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/imaging)。

### 5.3 边界对齐

`getPixels` 可能把实际返回边界裁剪到包含像素的区域，因此实现不能假定返回缓冲区始终覆盖请求矩形。

捕获模块 MUST：

1. 以请求边界创建目标宽高缓冲区。
2. 根据 API 返回的 `sourceBounds` 计算偏移。
3. 把实际像素复制到目标缓冲区正确位置。
4. 对缺失像素填充透明值；若返回 RGB，则根据产品策略补充 Alpha 或保留 3 通道。
5. 对选区蒙版执行同样的边界对齐。

这样能够避免透明边缘和画布边缘导致生成结果错位。

### 5.4 内存管理

- 仅请求有效选区区域。
- 将 `PhotoshopImageData` 复制到 TypedArray 后立即调用 `dispose()`。
- 大数组不进入 React State；Controller 只保存引用和摘要元数据。
- 完成、取消或失败后清空缓冲区引用。
- 记录选区像素数和预计内存，用于分析大选区性能与失败原因，但不据此设置固定像素上限。

## 6. API 传输设计

UXP `fetch` 支持 `ArrayBuffer`、TypedArray、Blob 和 FormData，但需要在 Manifest 中声明网络域名。参考 [UXP Fetch](https://developer.adobe.com/photoshop/uxp/2022/uxp-api/reference-js/global-members/data-transfers/fetch)。

### 6.1 Grsai 图像格式

Host 使用经 UXP 兼容验证的 Jimp 浏览器构建完成图像编解码：捕获的 RGB/RGBA8 转为 PNG Base64 Data URL，作为 Grsai `images` 参考图；结果 URL 下载为 `ArrayBuffer` 后解码成 RGBA8。模型输出会按“等比覆盖 + 居中裁切”归一化为选区外接矩形尺寸。Gray8 选区蒙版始终留在 Host，只在 Photoshop 回传时使用。

### 6.2 异步任务

- `POST /v1/api/generate` 创建任务，固定使用 `replyType: "async"`。
- `GET /v1/api/result?id={id}` 查询状态并取得结果 URL。
- 直接下载 `results[0].url`，在 Host 中解码。
- Grsai 当前没有公开远程取消接口；本地取消会停止请求和轮询。

详细字段见 [API 契约](./api-contract.md)。

### 6.3 OpenAI Images Edit

- 使用 `POST /v1/images/edits`，由 UXP Host 构建 `multipart/form-data`。
- 选区合成像素编码为 PNG `image[]`；Gray8 选区按 OpenAI mask 语义反转为 PNG Alpha 后作为 `mask`。
- 比例与分辨率映射为模型支持的精确 `size`，并提交 `quality` 与 `output_format: png`。
- 同步响应中的 `data[0].b64_json` 被包装为统一的已完成任务。

### 6.4 Google Gemini Interactions

- 使用 `POST /v1beta/interactions` 创建 `background: true` 的图片交互任务。
- Prompt 与 PNG Base64 参考图作为同一条 user message 的 text/image content。
- 仅提交模型支持的 `aspect_ratio` 与 `image_size`；通过 `GET /v1beta/interactions/{id}` 轮询。
- Google 当前协议没有独立 mask 字段，因此选区蒙版只在 Photoshop 写回时使用。

### 6.5 Kie.ai Market Jobs

- 小于上传阈值的选区 PNG 使用 `POST https://kieai.redpandaai.co/api/file-base64-upload`，较大文件改用流式上传。
- 对需要独立蒙版的模型，把 Gray8 选区编码成不透明黑白 PNG 后单独上传；其余模型仅上传选区参考图。
- 根据官方模型契约映射 `input_urls`、`image_input`、`image_urls` 或 `image_url`，不把不同模型强行套入同一个请求结构。
- 使用 `POST /api/v1/jobs/createTask` 创建任务，再通过 `GET /api/v1/jobs/recordInfo` 轮询 `waiting / queuing / generating / success / fail`。
- 成功后解析字符串形式的 `resultJson`，下载首个 `resultUrls` 图像，并复用统一的裁切、图层与蒙版写回流程。
- Kie.ai 没有公开远程取消任务接口，因此取消操作只中止本地请求和轮询。

### 6.6 Provider Registry

- Provider 定义包含受信任节点、认证标签、余额能力和模型目录协议。
- API Key 按 Provider ID 分开保存在 UXP `secureStorage`；UI 只能看到是否已保存及脱敏提示。
- Grsai、OpenAI 与 Google 从供应商接口动态读取模型；Kie.ai 因未公开运行时模型目录端点，使用其官方 OpenAPI 文档维护受控能力目录。
- Provider Adapter 返回每个模型的比例、分辨率和质量能力，不使用生成失败时的隐式兜底模型。
- Grsai 与 Kie.ai 支持余额查询；OpenAI 与 Google Provider 不显示无效的 API Key 余额功能。

### 6.7 Manifest

Manifest v5 至少需要：

```json
{
  "manifestVersion": 5,
  "host": {
    "app": "PS",
    "minVersion": "25.2.0"
  },
  "requiredPermissions": {
    "network": { "domains": "all" }
  }
}
```

开发 Manifest 暂时允许全部网络域名，因为 Grsai 的成功结果可能来自动态 CDN Host；Provider Base URL 仍由注册表固定，UI 不允许输入任意 URL。正式打包前应在获得所有结果 CDN 的稳定清单后收紧域名权限。

## 7. 网络与 Photoshop modal 边界

不得把捕获、上传、排队、生成和下载的整个过程包在 `executeAsModal` 内。正确划分：

1. 读取文档和像素快照。
2. 释放 Photoshop 数据对象。
3. 在普通异步流程中调用网络并等待结果。
4. 验证目标文档。
5. 仅把“创建图层、写入像素、创建/写入蒙版”放入 `executeAsModal`。

`executeAsModal` 提供对 Photoshop 修改操作的独占范围，长时间持有会影响宿主交互。参考 [executeAsModal](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/executeasmodal)。

## 8. 结果验证

写回前验证：

- HTTP 与业务状态为成功。
- `width * height * components` 等于响应字节长度。
- `componentSize === 8`。
- `colorSpace === "RGB"`。
- 组件数为 3 或 4。
- 输出宽高等于捕获边界宽高。
- 原 `documentId` 仍存在。
- 文档画布宽高未改变。
- 写回锚点仍有效，或能按照降级规则选择安全位置。

若目标文档不是当前活动文档，不自动切换和写入；状态转为 `result-ready`，提示用户切回原文档后插入。

## 9. Photoshop 回写设计

### 9.1 写回算法

在单个 `executeAsModal` 和单个历史事务内：

1. 再次确认目标文档和画布尺寸。
2. 创建新像素图层。
3. 尽可能把新图层放到捕获时活动图层上方；锚点不存在时放置到安全的顶层位置。
4. 使用 `imaging.createImageDataFromBuffer` 创建 RGB/RGBA `PhotoshopImageData`。
5. 使用 `imaging.putPixels` 和原始 `left/top` 坐标写入新图层。
6. 为新图层创建空的 user layer mask。
7. 从捕获的 Gray8 缓冲创建 Grayscale `PhotoshopImageData`。
8. 使用 `imaging.putLayerMask` 把蒙版写到同一 `left/top` 坐标。
9. 释放两个 ImageData。
10. 将新图层设为活动图层并提交历史事务。

Imaging API 提供 `putPixels`、`createImageDataFromBuffer` 和 `putLayerMask`。创建空 user mask 的 DOM 或 `batchPlay` 描述符需要在技术原型中确认；相关描述符必须封装在 `photoshop/descriptors/` 内。

### 9.2 原子性与回滚

- 图层创建后的任何步骤失败，都必须在同一 modal/history 作用域中删除半成品图层或回滚历史状态。
- 写回方法必须返回明确的 `layerId`，Controller 据此进入成功状态。
- 一个任务只能调用一次写回提交。

### 9.3 选区保持

首选直接创建空蒙版并调用 `putLayerMask`，不修改当前选区。

如果 Photoshop 版本要求通过当前选区创建图层蒙版，则必须：

1. 捕获写回瞬间的当前选区。
2. 临时装载请求时的选区。
3. 创建图层蒙版。
4. 恢复写回前选区。

以上步骤必须位于同一 modal scope，用户不应看到选区被永久替换。

## 10. 文档变化与并发

### 10.1 快照

```ts
interface SelectionSnapshot {
  documentId: number;
  documentWidth: number;
  documentHeight: number;
  anchorLayerId: number | null;
  bounds: { left: number; top: number; right: number; bottom: number };
  width: number;
  height: number;
  sourceComponents: 3 | 4;
  sourcePixels: Uint8Array;
  selectionMask: Uint8Array;
}
```

### 10.2 冲突策略

| 变化 | MVP 行为 |
| --- | --- |
| 用户切换活动文档 | 等待用户切回，不写入其他文档 |
| 原文档关闭 | 保留已生成结果，禁止自动插入 |
| 画布尺寸变化 | 禁止自动插入，提示重新生成 |
| 原活动图层删除 | 新图层放到文档安全顶层 |
| 用户修改当前选区 | 使用请求快照作为图层蒙版，不覆盖用户新选区 |
| 用户再次点击生成 | 立即创建并提交独立任务；服务端负责生成调度 |

## 11. 本地任务与历史持久化

- `task-store` 保存活动任务状态、轮询信息和写回上下文。
- `history-store` 只保存 Prompt、模型、参数、尺寸、时间、错误和任务终态。
- 历史永久保留最近 200 条轻量记录，超过后淘汰最旧项；用户可在历史页清空全部记录。
- 任务卡显示创建时间，历史显示终态时间，统一使用本地 `YYYY-MM-DD HH:mm:ss`。
- 成功写回时以同一时间戳生成历史时间与图层名：`Overlayer · <model-id> · YYYYMMDD-HHmmss`。
- `prompt-store` 在 Host `localStorage` 中维护提示词名称、内容、创建时间和更新时间，并通过 Bridge 提供新增、编辑、删除与列表能力。
- 历史不保存结果像素或文件引用；完成、失败或取消后立即释放任务的大型资源。
- MVP 不提供并行任务数量设置。
- 自动回传前重新验证目标文档；无法验证时状态改为 `ready-to-insert`。
- 多任务同时完成时，`writeback-queue` 一次只执行一个 `executeAsModal`。

## 12. UI 技术策略

- `ui-prototype/` 是唯一 UI 源码，使用 React、Pico CSS 与 Lucide。
- 浏览器审阅运行 `MockBridge`；Photoshop WebView 运行 `UxpBridge`。两个运行时使用相同组件和 CSS 构建产物。
- UXP Host 不渲染业务 UI，只加载 `plugin:/webview/index.html`，并通过 `postMessage` 提供 Photoshop 能力。
- `ui-prototype` 禁止直接引用 `photoshop` 或 `uxp`；构建校验会扫描 WebView bundle 防止能力层泄漏。
- 大型像素、蒙版和生成结果不经过消息桥。Host 负责像素、网络与写回，UI 只接收任务状态、错误和结果标识。
- WebView 本地内容不依赖 `localStorage`；设置与任务持久化由 Host 管理。
- 使用 `ol-` 类名前缀和组件级 CSS。Pico、Lucide 的版本和许可证随前端依赖锁定。
- UI 审阅使用 Vite 和 Edge Headless，固定生成 300px、340px、400px 面板截图；进入 Photoshop 前先完成浏览器审阅。

## 13. 安全设计

- Token 使用 `require("uxp").storage.secureStorage`。
- 日志只记录本地任务 ID、服务端请求 ID、阶段、耗时和错误码。
- 不记录 Token、完整 Prompt、图像字节和模型供应商密钥。
- 生产环境 API 域名固定，禁止任意 URL。
- API 负责内容审查、速率限制、配额和供应商密钥管理。
- 对 401/403 不自动无限重试。

## 14. 技术验证清单

正式开发前先完成最小 Spike：

1. 读取矩形、套索、羽化选区的合成像素和 Gray8 蒙版。
2. 验证透明边缘下 `sourceBounds` 的对齐逻辑。
3. 将本地构造的 RGBA 缓冲写入指定文档坐标。
4. 创建空 user layer mask，并通过 `putLayerMask` 写入羽化蒙版。
5. 把整个回写压缩为一个 Photoshop 历史步骤。
6. 验证 TypedArray → Blob → FormData 上传，以及 ArrayBuffer 下载。
7. 测试 512²、1024²、2048²、4096² 选区的时间和内存。
8. 验证生成期间切换、关闭、缩放画布后的冲突策略。
9. 验证四种 Photoshop 主题和 230px 左右的窄面板。
10. 验证面板关闭后任务轮询、完成通知和自动回传仍能继续。
11. 验证多个任务同时完成时写回队列不会并发进入 modal scope。
12. 验证历史 Prompt/参数恢复与终态任务资源释放。

## 15. 已知风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| WebView 资源开销与宿主差异 | 面板启动、焦点或输入体验异常 | 单 WebView；浏览器先验收；在 Photoshop 中验证中文输入、缩放和焦点 |
| 大选区原始像素体积大 | 内存与上传耗时高 | 只读取选区交集、及时释放像素缓冲区；尺寸兼容性由供应商 API 响应反馈 |
| 文档在生成期间变化 | 坐标错误或误写 | 快照、写回前校验、禁止跨文档静默写入 |
| 模型供应商协议变化 | 插件频繁升级 | 协议集中在独立 Provider Adapter，并用契约冒烟覆盖 |
| 创建图层蒙版 API 差异 | 回写失败 | 先做 Spike；必要时集中使用 batchPlay fallback |
| 色彩空间差异 | 结果色偏 | 输入/输出统一 sRGB 8 位，写入时提供明确 profile |
