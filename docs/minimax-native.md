# 孢子 AI · MiniMax 图像服务接入和验收

适用于新版工作台、批量制作、图文、独立封面与旧稿导入后重新制作。默认用图像模型生成完整海报。视频继续使用确定性代码动画与 FFmpeg，图文页继续使用分镜排版。封面独立下载，不自动插进 MP4，也不改变视频时长。当前未接文生视频或配音模型。

## 配置

从服务管理器把以下非敏感值注入 Node 服务。服务器需能访问 HTTPS 接口。确认生产文本模型名后继续沿用，勿覆盖现有 RAIBBIT_AI_MODEL。

```dotenv
RAIBBIT_AI_BASE=https://api.minimaxi.com/v1
BITBOTH_IMAGE_REGION=cn
BITBOTH_IMAGE_MODEL=MiniMax-H3-Image
```

- 在部署系统的密钥管理处替换已暴露的凭据。用 RAIBBIT_AI_KEY 配文本，用 BITBOTH_IMAGE_KEY 配图片。不要在前端、本文件、日志或 Git 中放密钥。不需要把密钥发回聊天。
- 新版优先使用独立的图片密钥。未单配时，仅在文本地址为受支持的官方 HTTPS 域名且区域一致时尝试复用文本密钥。中转站需另配。复用不保证该账号已开通图像接口，需以实际回包为准。文本和生图权限需分别验收。
- 国内入口按项目现有配置使用 api.minimaxi.com。若实际账号要求文档中的 api.minimax.cn，可将 RAIBBIT_AI_BASE 改成 https://api.minimax.cn/v1 并先验证文本兼容性。io 区域使用 api.minimax.io，禁止跨区域重试。无自动改道。另一受支持的图片模型为 MiniMax-H3-Image-Highspeed。
- TAVILY_API_KEY 用于通用网页检索。缺少时可查已接公开索引和原站。查看检索结果和逐幕引用，不能只看联网开关。搜索、文本和图像分别验收。
- 旧版代理的 /api/ai/chat 与 /api/ai/image 现在要求站内登录。/api/ai/status 不再提供浏览器密钥，旧的 RAIBBIT_AI_BROWSER_FALLBACK 开关不再生效。旧版代理继续读取 RAIBBIT_AI_KEY 和 RAIBBIT_AI_IMG_MODEL。新版封面直接走 server/lib/minimax-image.mjs。
- 模型可能计费。一次新封面请求 n=1，重新生成会再发起一次。无自带底图且选了 AI 底图时另请求一张。沿用已有权益规则，首条视频含返修，付费一次不限条数。独立图文和封面不占视频试用。上线前设置供应商侧消费告警并监控滥用。单机队列并发限制不能代替预算保护。

## 数据流

1. 首页提供三种正式输出。新任务保存选题、素材 ID 和选项。服务端先检索和审稿，再将封面短标题、主题、画面线索、风格要求发送到图像模型。文本模型仅输出结构化脚本。未拿到合格分镜时不会发起生图。
2. 封面默认 POST /v1/images/generations。选人物或风格参考图并勾选授权时走 /v1/images/edits，只取最后一张符合用途的图片，以 JSON images[0].image_url 发送 PNG 数据。短边需至少 128 像素，比例不超过 4 比 1。素材上传时浏览器将长边限制到 2560。该素材也可用于后续重绘或重新研究。
3. 自带底图优先成为视频或图文背景，Logo 只做本地合成。底图与 Logo 原图均不会作为模型参考发送，除非另行指定该素材为参考图。底图生成失败时提示使用默认版面。封面由图像模型完成标题和主体，未上传 Logo 时原样保存返回 PNG。
4. 请求指定 1080×1920、PNG、非流式、b64_json。检查 HTTP、业务错误、单图 error、文件头、解码和尺寸。正确尺寸不保证中文拼写，发布前需人工对照标题和数字。未实现 OCR 校验。登录后可从作品页按要求单独重绘。
5. POST /api/studio-v1/works/{id}/reprint 传 version、coverRevision 与可选 redraw（最多 360 字），202 表示已入队。轮询同作品 /status 到 job 为空，再读取作品。重绘成功后 coverRevision 递增，封面版本对应当前作品版本。重绘失败时保留同版旧图并提示 coverIssue。重绘不重做 MP4，不扣第二次试用。普通返修在封面构思、参考图及 Logo 相同的情况下复用已有模型图。
6. 缺图的 MP4 或图文可独立下载，ZIP 内有封面待生成说明。未生成任何封面的独立封面任务不提供下载。根据作品号运行 node tools/trace-work.mjs 日志路径 完整作品号，查看 cover、plate 阶段的状态、成功模型名、操作和耗时。不要向外分享原始生产日志。

## 目标环境实测

在和服务进程相同的环境与依赖下执行，默认不收费。第二条命令只用于已授权的真实生图检查，会向供应商请求一张测试图片，可能计费。请勿设置测试脚本的 NODE_OPTIONS。

```bash
node tools/minimax-smoke.mjs
node tools/minimax-smoke.mjs --generate-one
```

成功应打印临时 PNG 路径、字节数与耗时。打开原图确认中文字、主体和留白。然后在预发布页面提交一条陌生选题，看制作记录，核对图像操作、供应商用量和 PNG。再分别上传个人 Logo、底图和已授权的风格图，勾选授权。核对编辑接口和 Logo 原样保留。测试重绘时比较视频文件字节和试用记录。任何本地测试样张都不能替代该步骤。

| 结果 | 处理 |
|---|---|
| IMAGE_CONFIG / IMAGE_MODEL / IMAGE_REGION | 检查服务进程实际环境，重启后复测 |
| IMAGE_AUTH / IMAGE_PERMISSION | 检查区域、密钥类型和模型权限 |
| IMAGE_QUOTA / IMAGE_RATE | 核对账户额度、限流和批次大小 |
| IMAGE_REFERENCE / IMAGE_INVALID / IMAGE_REJECTED | 检查参考图尺寸、模型名、参数与内容，必要时取消参考图并重新提交 |
| IMAGE_FORMAT | 检查是否返回合规 PNG，不能把 URL、空数据或错误消息当图片 |
| IMAGE_TIMEOUT / IMAGE_NETWORK / IMAGE_UPSTREAM | 先核查供应商后台是否已计费，再决定是否重试 |

参考 [文生图](https://platform.minimax.cn/docs/api-reference/image-generation-h3-generations) 和 [图像编辑](https://platform.minimax.cn/docs/api-reference/image-generation-h3-edits)。接口文档不能证明特定账号或旧域名拥有调用权限。
