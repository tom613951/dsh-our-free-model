<div align="center">
  <img src="icon.svg" alt="dsh-our-free-model" width="96">

# dsh-our-free-model

[![License: MIT](https://img.shields.io/badge/license-MIT-263146?style=flat-square)](LICENSE)
![Version](https://img.shields.io/badge/version-3.0.0-2f6f4f?style=flat-square)
![Upstream](https://img.shields.io/badge/upstream-Ebony--Vinyl%2Fdsh--our--free--model%40v3.0.0-4b6fff?style=flat-square)

面向 **DeepSeek Harness（DSH / DSH NEXT）** 与独立本地运行时的多模型聚合及通道接入插件。  
本仓库为基于上游 [Ebony-Vinyl/dsh-our-free-model](https://github.com/Ebony-Vinyl/dsh-our-free-model) 的个人维护分支，在完整同步上游 **`v3.0.0`** 核心能力的基础上，持续维护 WorkBuddy / CodeArts 通道、Qoder 实时目录探测与 UMID 适配、自动签到状态细化、运行时稳定性修复及精简前端界面。

</div>

---

## 仓库定位与分支说明

- **维护仓库**：[tom613951/dsh-our-free-model](https://github.com/tom613951/dsh-our-free-model)（当前版本 `3.0.0`，已同步上游 Release `v3.0.0` / 提交 `04976f4`）
- **运行形态**：
  - **DSH 插件宿主**（`index.js` / `client.js`）：作为 Cordis 插件挂载至 `dsh` / `DSH NEXT`，无需修改宿主内核即可暴露模型适配器与控制面板（`/api/our-free-model/*`）。
  - **独立本地服务**（`packages/standalone`）：可脱离 DSH 独立运行，提供兼容 OpenAI Chat Completions、OpenAI Responses 与 Anthropic Messages 的本地 HTTP 网关及独立管理控制台。

---

## 相对上游的主要维护内容

1. **完整保留并修复 WorkBuddy / CodeArts 通道**
   - 保留 `CodeArts`（华为云）、`WorkBuddy 国内版`（`copilot.tencent.com` / CodeBuddy 端点）与 `WorkBuddy 国际版`（`workbuddy.ai`），共计 **13 个内置账号接入通道**。
   - 保留 `WorkBuddy 国际版` 会话保活心跳机制。
   - 修复 `CodeArts` 流式响应中混入 `502 Bad Gateway` HTML 或网络超时（`ChannelNetworkError` / `TimeoutError`）时的错误分类与可重试判定，避免误判渠道不可用。
2. **Qoder / Qoder CN 实时目录探测、UMID 与 `HungerG` 适配**
   - 同时融合本地 WASM 签名（`qodercontext_prepareRequest` + `prepareAuthRequest`）的实时目录探测、`model.refresh` 手动刷新与多域名回退，支持 `HungerG`（`hmodel`）免费标识及 UMID 自动获取与本地缓存。
3. **每日自动签到状态细分与前端展示优化**
   - `auto-checkin` 区分可重试失败与终态风控/无积分（`nonRetryableFailed`），支持 Qoder 10:00 前后 `inactive` 判定及按渠道生成汇总 `channelSummaries` 与单账号 `logger.warn` 记录。
   - 控制面板与独立控制台均支持不截断显示上次结果并展开各渠道明细状态标签。
4. **`pnpm` 硬链接安装兼容性修复**
   - 采用上游与本分支联合验证的包完整性校验方案，允许随包只读制品存在内容寻址硬链接（解决 **DSH NEXT** `pnpm` 硬链接安装下报错无法加载的问题），同时严格拒绝祖先/文件符号链接并保留运行时数据目录 `nlink === 1` 边界。
5. **同步上游 `v3.0.0` 新特性并精简界面**
   - 完整同步：扩展市场发布包安装、Headroom 上下文压缩接入、俄语（`ru`）界面、双行分组导航与暗色/实体分层样式、默认开启的 GitHub 反馈收集器（`FEEDBACK_ENABLED = true`）、隐私与本机订阅发现显式授权说明、原子化账号备份及 Fail-Closed `FileAutoCheckinStore`。
   - 精简剔除：移除内置第三方中转站横幅、外部推荐项目页（`picks`）、高开销 `backdrop-filter` 毛玻璃与「视觉特效」开关，保留 **13 个功能页**（12 个核心页 + `feedback` 开关页），交互轻快直接；仓库 Star 入口指向本维护仓库。

---

## 核心功能概览

### 1. 多车道模型接入

| 车道 / 入口 | 说明 | 认证方式 |
| --- | --- | --- |
| **免费车道（OpenCode Zen / Kilo AI）** | 直连公共免费模型池，支持按本机出口实时测活、地区受限隔离（`region-limited`）、429 额度断路器与流式响应体嗅探 | 无需账号或 API Key |
| **账号接入通道（EAC Router）** | 集成 `CodeArts`、`WorkBuddy 国内版/国际版`、`LobsterAI`、`Qoder`、`Qoder 中国版`、`TRAE`、`Cline`、`Loomy`、`Raccoon`、`MiniMax Code`、`ZCode`、`Gemini` 共 **13 个通道**，支持多账号池调度、每日积分领取与本地 OpenAI 网关（默认 `127.0.0.1:8326`） | 浏览器 / 设备码 / OAuth 登录 |
| **聚合渠道（Aggregate）** | 内置 `77` 家供应商注册表（OpenRouter、DeepSeek、Gemini、Groq、Ollama 等），统一以 `provider/model` 接入 Chat / Responses / Anthropic 协议 | 自备 API Key 或本机免密服务 |
| **EAC 协付车道** | 面向兼容宿主提供的协付模型池，采用包内密封与 HMAC 签名请求网关 | GitHub 登录 + Star 校验 |

### 2. 路由、推理控制与 Token 优化

- **命名降级链（`combo:<name>`）**：跨车道组合模型，支持 `fallback` 顺序回退与 `round-robin` 轮询粘滞策略；首字正文输出前失败自动透明切换。
- **推理强度透传与预算控制**：对声明档位菜单的模型原样下发 `reasoning_effort`；对其余支持思考的模型按 Light / Balanced / Deep 阶梯映射真实输出 Token 上限。
- **Token 优化与 Headroom 压缩**：内置基于 RTK 规则的 `tool_result` 上下文压缩、可选提示词精简模式（`caveman` / `ponytail`，默认关闭）、可选接入本机 `headroom` 代理整段压缩，以及 5 类本地直答逻辑。

### 3. 本地多协议网关与安全边界

- **多协议端点**：统一暴露 `/v1/chat/completions`、`/v1/responses`、`/v1/messages`（Anthropic Messages）、`/v1/messages/count_tokens` 与 `/v1/models`。
- **局域网中继隔离**：渠道网关默认绑定回环地址，可选启用受控局域网转发中继，使用独立签发与可轮换的中继密钥，原始上游凭据不离开宿主进程。
- **扩展运行平台（`src/plugin-platform`）**：消费锁定原生扩展包 `vendor/ofm-native`（内置 22 个 F06 校验包：18 Provider、3 Middleware、1 Tool），支持 Worker 隔离、市场发布包安装与权限声明校验。

---

## 安装与使用

### 方式一：在 DSH / DSH NEXT Profile 中安装（推荐）

在目标 profile（如桌面端 profile）的 `package.json` 中指向本仓库并安装：

```json
{
  "dependencies": {
    "dsh-our-free-model": "github:tom613951/dsh-our-free-model"
  }
}
```

```powershell
pnpm update -w dsh-our-free-model
```

### 方式二：通过本机克隆目录挂载至 DSH CLI

```powershell
git clone https://github.com/tom613951/dsh-our-free-model.git
dsh plugin --profile web add /path/to/dsh-our-free-model
```

安装后重启宿主应用即可在模型选择器与「设置 → Our Free Model」中启用。

### 方式三：独立本地服务模式

```powershell
git clone https://github.com/tom613951/dsh-our-free-model.git
cd dsh-our-free-model
npm install
npm run start:standalone
```

独立服务默认监听 `127.0.0.1:18900`，数据目录位于 `~/.our-free-model`，详细参数见 [独立服务说明](packages/standalone/README.md)。

---

## 构建与校验

本仓库提供完整的构建一致性校验与离线测试脚本（均在本地运行，不依赖外部推理配额）：

```powershell
# TypeScript 类型检查
npm run typecheck
npm run typecheck:standalone

# 构建产物体积与源码一致性校验
npm run build:release-platform -- --check
npm run channel-pack -- --check
npm run build:standalone-channels -- --check
npm run build:standalone-ui -- --check
npm run build:legacy-payload -- --check

# 客户端文案与样式静态检查
node scripts/client-lint.mjs

# 离线回归测试（contributor 模式）
node scripts/test-all.mjs --mode contributor

# 插件平台硬链接与运行时测试
node --test src/plugin-platform/tests/pnpm-hardlink-package.test.mjs
```

> 注：`src/plugin-platform/tests/` 中部分扩展包构建与安装集成测试依赖外部兄弟仓库 `../ofm-extensions`，在仅克隆本仓库的环境下会自动报模块路径缺失，属于预期行为。

---

## 相关文档

- [安装与排错指南](docs/install.md)
- [核心功能与实测说明](docs/features.md)
- [系统架构说明](docs/architecture.md)
- [网络请求与隐私边界](docs/privacy-and-network.md)
- [独立服务使用说明](packages/standalone/README.md)

---

## 开源许可与致谢

本项目基于 [MIT License](LICENSE) 开源，上游版权归属与历史变更记录遵循原仓库声明；所集成的第三方组件与数据来源许可证汇总见 [LICENSES/README.md](LICENSES/README.md)。

- 上游项目：[Ebony-Vinyl/dsh-our-free-model](https://github.com/Ebony-Vinyl/dsh-our-free-model)
- 渠道包基础：[iJetLi/dsh-providers-hub](https://github.com/iJetLi/dsh-providers-hub)（`vendor/channel-pack/NOTICE.md`）
- 模型元数据参考：[anomalyco/models.dev](https://github.com/anomalyco/models.dev)
