# Overlayer 多供应商 API 适配契约

- 更新日期：2026-07-15
- Grsai：已接入并通过真实任务验证
- Kie.ai：已接入，Nano Banana 2 与 GPT Image 2 已通过真实任务验证
- OpenAI / Google：已按公开协议接入并通过本地协议级冒烟测试，等待真实 API Key 做账号级验收

## 1. 总体设计

Task Manager 只依赖统一的 Provider Adapter，不直接理解供应商字段。每个 Adapter 负责认证、输入图片编码、参数映射、提交、轮询或同步结果归一化，以及结果图片提取。

| Provider | 协议 | 认证 | 模型目录 | 生成方式 |
| --- | --- | --- | --- | --- |
| Grsai | Grsai Generate API | `Authorization: Bearer` | Grsai 模型列表 | 异步任务 + 轮询 |
| OpenAI | Images API | `Authorization: Bearer` | `GET /v1/models` | `POST /v1/images/edits` 同步返回 |
| Google | Interactions API（v1beta） | `x-goog-api-key` | `GET /v1beta/models` | 后台 Interaction + 轮询 |
| Kie.ai | Market Jobs API | `Authorization: Bearer` | 官方文档能力目录 | 临时上传 + 异步任务 + 轮询 |

所有 API Key 都由 UXP Host 从 `secureStorage` 读取。Key、输入图片和结果字节不会经过 React WebView，也不会写入源码、任务历史或日志。四个 Provider 的凭据按 Provider ID 分开保存。

## 2. 统一任务输入与输出

Provider Adapter 接收：

- Provider 设置、模型准确 ID、Prompt、输出比例、分辨率、质量与 Timeout。
- Photoshop 选区外接矩形内的 RGB/RGBA8 合成像素。
- 同一矩形内的 Gray8 精确选区蒙版。

Adapter 的创建与查询结果统一为：

```js
{
  id: "provider-task-id",
  status: "queued | running | succeeded | failed | cancelled",
  result: { bytes, mimeType } | null,
  error: { code, message } | null
}
```

同步接口也会包装为已完成的统一任务。Task Manager 因此可以用同一条 Photoshop 写回链路处理四个 Provider。

## 3. Grsai Adapter

本次扩展不修改 Grsai 的既有端点与生成字段。

### 3.1 节点与认证

| 节点 | Base URL |
| --- | --- |
| 全球节点 | `https://grsaiapi.com` |
| 国内节点 | `https://grsai.dakka.com.cn` |

```http
Authorization: Bearer <api-key>
```

模型列表与余额：

```http
POST /client/serverGrsai/getModelList
POST /client/openapi/getAPIKeyCredits
```

插件只保留名称匹配 `gpt-image-*` 或 `nano-banana*` 的图像模型，并使用接口返回的名称、积分、说明和维护状态。

### 3.2 创建与查询

```http
POST /v1/api/generate
GET /v1/api/result?id=<task-id>
```

参考图为 PNG Data URL，放入 `images`。请求固定使用 `replyType: "async"`。Nano Banana 提交 `aspectRatio` 与受模型能力限制的 `imageSize`；`gpt-image-2-vip` 使用 Grsai 文档要求的像素尺寸映射。成功后下载第一项 `results[].url`。

Grsai 当前没有公开远程取消端点；取消会停止本地请求和后续轮询。原始 Gray8 蒙版不上传，只用于 Photoshop 写回。

## 4. OpenAI Adapter

### 4.1 模型发现与状态

```http
GET /v1/models
GET /v1/models/<model-id>
Authorization: Bearer <api-key>
```

目录只显示 ID 匹配 `gpt-image-*` 的模型。当前 UI 对 `gpt-image-2` 使用 1K/2K/4K、安全比例尺寸与 `auto/low/medium/high` 质量；较旧 GPT Image 型号使用其较小的受支持尺寸集合。模型目录以账号实际可访问的响应为准，不在插件中伪造兜底模型。

### 4.2 图片编辑请求

```http
POST /v1/images/edits
Authorization: Bearer <api-key>
Content-Type: multipart/form-data
```

FormData 字段：

| 字段 | 值 |
| --- | --- |
| `model` | 用户选择的准确模型 ID |
| `prompt` | Prompt |
| `image[]` | 选区合成像素编码的 PNG Blob |
| `mask` | 与输入图同尺寸的 PNG Blob |
| `size` | 由比例与分辨率映射得到的 API 尺寸 |
| `quality` | `auto`、`low`、`medium` 或 `high` |
| `output_format` | `png` |
| `n` | `1` |

OpenAI 的 mask 语义是透明区域可被替换，因此编码时会把 Photoshop 选中值反转成 Alpha：完全选中为 `0`，完全未选中为 `255`，羽化值连续保留。输入图片和 mask 均限制在 50 MB 内。

成功结果读取 `data[0].b64_json`，解码为 PNG 字节后进入统一写回流程。该接口为同步响应；任务取消只能中止本地等待，不能撤回已经送达服务端的请求。

## 5. Google Adapter

### 5.1 模型发现与状态

```http
GET /v1beta/models?pageSize=1000
GET /v1beta/models/<model-id>
x-goog-api-key: <api-key>
```

模型目录支持分页，只显示 Gemini 图像模型。模型 ID、版本与账号可用性均以 Google 返回结果为准。目前能力映射覆盖 `gemini-2.5-flash-image`、`gemini-3.1-flash-lite-image`、`gemini-3.1-flash-image`、`gemini-3-pro-image` 及其返回的兼容版本。

### 5.2 后台图片编辑

```http
POST /v1beta/interactions
GET /v1beta/interactions/<interaction-id>
POST /v1beta/interactions/<interaction-id>/cancel
x-goog-api-key: <api-key>
Content-Type: application/json
```

请求体核心字段：

```json
{
  "model": "gemini-3.1-flash-image",
  "input": [
    { "type": "text", "text": "修改选区中的内容" },
    { "type": "image", "data": "<png-base64>", "mime_type": "image/png" }
  ],
  "response_format": {
    "type": "image",
    "mime_type": "image/png",
    "aspect_ratio": "4:3",
    "image_size": "1K"
  },
  "background": true,
  "store": true
}
```

只对支持的模型提交 `image_size`。完成后从最后一个 `model_output` step 的 image content 读取 Base64 `data`。Google 当前该接口没有与 OpenAI `mask` 等价的独立输入字段，因此原选区蒙版不会伪装进请求；它仍在 Photoshop 回传时精确控制新图层的可见范围。

## 6. Kie.ai Adapter

Kie.ai Market 没有公开运行时模型列表接口，因此插件使用其 `llms.txt` 与各模型 OpenAPI 文档维护受控图像编辑目录，不伪造未经文档确认的模型。当前目录覆盖 GPT Image 2/1.5、Nano Banana 2/2 Lite/Pro/Edit、Seedream 4.0/4.5/5 Pro、Flux 2 Pro/Flex、Grok Imagine、Qwen/Qwen 2 与 Ideogram V3 Edit/Remix。

```http
GET  /api/v1/chat/credit
POST https://kieai.redpandaai.co/api/file-base64-upload
POST https://kieai.redpandaai.co/api/file-stream-upload
POST /api/v1/jobs/createTask
GET  /api/v1/jobs/recordInfo?taskId=<task-id>
Authorization: Bearer <api-key>
```

选区 PNG 小于等于 7.5 MB 时使用 Base64 上传，更大时改用文件流上传。Adapter 按模型能力把上传地址放入准确字段：`image_input`、`image_urls`、`input_urls` 或 `image_url`。Ideogram V3 Edit 额外上传黑白选区蒙版到 `mask_url`。轮询结果会把 `waiting/queuing/generating/success/fail` 归一化，并二次解析字符串形式的 `resultJson.resultUrls`。

GPT Image 2 的 1:1 不显示 4K，5:4/4:5 只显示 1K；Seedream 4.5/5 Pro 将 2K/4K 映射为 `basic/high`。Kie.ai 当前没有公开 Market 任务取消接口，本地取消会终止请求与轮询。

## 7. 输出归一化与 Photoshop 回传

供应商结果可能是 URL、Base64 或二进制。Adapter 统一交给 Host 解码为 sRGB RGBA8，再按“等比覆盖 + 居中裁切”归一化为选区外接矩形尺寸。Task Manager 随后：

1. 验证原文档仍存在、仍为活动文档且画布尺寸未改变。
2. 创建新的像素图层，并在原始 `left/top` 坐标写入结果。
3. 将捕获时的 Gray8 选区写成该图层的 user mask。
4. 在同一个 Photoshop 历史步骤中提交；失败时删除半成品图层。

若用户切换到其他文档，任务进入 `ready-to-insert`，等待切回原文档后手动回传。

## 8. 错误、余额与资源释放

- HTTP 错误优先展示供应商返回的 `error`、`message` 或 `msg`。
- 网络错误、单次请求 Timeout、总任务 Timeout、内容违规、账号无权限和结果解析失败使用不同错误码。
- OpenAI 与 Google API 没有通用 API Key 余额查询端点，设置页不会显示无效的余额按钮；Grsai 与 Kie.ai 支持余额查询。
- 成功、失败或取消后释放选区像素、蒙版和结果缓冲区。
- 历史只保存 Prompt、模型、参数、尺寸、时间和终态，不保存图片结果。

## 9. 验证状态

- Grsai 余额、真实生成、轮询、结果下载与 Photoshop 模拟写回已经验证。
- OpenAI 已用协议级 mock 验证 Bearer 认证、模型目录、multipart 字段、输入 PNG、反相透明蒙版、尺寸/质量参数和 Base64 结果。
- Google 已用协议级 mock 验证 API Key header、分页模型目录、Base64 图片输入、后台 Interaction、轮询、取消与图片结果提取。
- Kie.ai 已用真实 Key 验证 80 积分查询、临时文件上传、Nano Banana 2（1K）与 GPT Image 2 图生图（1K）的创建、轮询和结果下载；两次任务均成功。
- 四个 Provider 均通过同一套任务、图层、蒙版、历史与资源释放冒烟测试。
- OpenAI / Google 仍需在用户提供真实 Key 后完成账号权限、实际模型 ID、配额与供应商侧错误文案的最终验收。
