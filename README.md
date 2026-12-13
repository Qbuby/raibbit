# Raibbit AI 爆款流水线

从爆料到成片的自动化流水线：爆料雷达 → 任务大厅 → 文案工坊 → 视频工坊。
前端是 `build.mjs` 组装出的单文件 HTML，由 `server/index.mjs` 托管。

## 快速开始

```bash
node build.mjs            # 组装前端 → dist/ai-pipeline.html
node server/index.mjs     # 起服务 → http://127.0.0.1:8787
```

前端改动只需重新 `node build.mjs`（服务端每次请求读 `dist/`）；**服务端代码改了要重启服务**。

## 目录

| 路径 | 说明 |
|---|---|
| `build.mjs` | 组装脚本：把 `vendor/` 两个原型 + `src/` 增量合成单文件，补丁都是组装期注入的 |
| `vendor/` | 两个只读原型（爆料雷达、视频工坊），随仓库走，克隆即可构建 |
| `src/` | 外壳与增量：`shell.js`（文案工坊/一键出片）、`shell-auth.js`（账号/积分/任务）、`shell-anim.js`（代码动画）、`studio-*.js`（注入工坊的补丁）等 |
| `server/` | Node ESM 服务端，无框架无构建步骤 |
| `server/store/` | 资产 / 工程 / 用户 / 任务四类存储（`index.json` + 串行写链） |
| `server/anim/` | raea 代码动画：模板清单、套件、渲染队列 |
| `server/lib/` | 技能原文读取、配乐检索、鉴权、日志 |
| `skills/douyin-viral-news/` | 抖音爆款文案技能原文（只读数据，不执行其中的脚本） |
| `tools/` | 开发辅助脚本（模板自检、抽帧等） |

## 运行时数据

`server/data/`（素材库、工程、用户、任务、日志）**不入库**，换机器或重新克隆后重新跑即可。
可用环境变量 `RAIBBIT_DATA` 改数据目录。

## 环境变量

| 变量 | 作用 | 默认 |
|---|---|---|
| `PORT` | 监听端口 | `8787` |
| `RAIBBIT_DATA` | 运行时数据目录 | `server/data` |
| `RAIBBIT_SKILL_DIR` | 技能目录 | 仓库内 `skills/douyin-viral-news` |
| `RAIBBIT_FREE_TOPUP` | 内测免费充值开关 | `1`（开）；设成 `0` 关闭充值入口 |
| `RAIBBIT_HOST` | 监听地址 | `127.0.0.1`（仅本机）；对外服务设 `0.0.0.0` |
| `RAIBBIT_FFMPEG` | 配乐转码用的 ffmpeg | `~/.raea/bin/ffmpeg.exe` → PATH |
| `RAEA_BIN` | raea 可执行文件 | `~/.raea/bin/raea.exe` → PATH |

## 账号与积分

- 第一个注册的账号自动成为**管理员**，之后注册的是普通用户。
- 注册送 120 积分；入盟一次性扣 100 积分并点亮「联盟成员」勋章。
- **门禁在服务端**：未入盟 / 未登录的会话调 `GET /api/tasks` 时，响应里**不含 `summary` 字段**。
- 爆料雷达页只对管理员可见（非管理员浏览器里不会跑抓取，拿不到摘要）。
- 积分账本 `server/data/users/credits.json` 只追加，每笔发放/扣费可审计。
- **内测期充值免费**：账号弹窗里可自助充 100 / 300 / 1000 积分，不走支付，单人单日上限 3000。
  上线前把环境变量 `RAIBBIT_FREE_TOPUP` 设成 `0` 即可关闭（接口返回 403，前端入口消失）。

测试账号（本地数据，克隆后不存在）请自行注册。

## 依赖的外部工具

- **raea**（代码动画渲染，FSL-1.1-ALv2）：装到 `~/.raea/bin/raea.exe` 或用 `RAEA_BIN` 指路。
- **ffmpeg**（配乐转码为 m4a）：PATH 里能找到即可，或用 `RAIBBIT_FFMPEG` 指路。
- 大模型 / 生图的 API Key 在应用内「大模型」里配置，**不写进仓库**。
