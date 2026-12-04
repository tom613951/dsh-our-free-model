<div align="center">
  <img src="icon.svg" alt="dsh-our-free-model" width="96">

# dsh-our-free-model

[![License: MIT](https://img.shields.io/badge/license-MIT-263146?style=flat-square)](LICENSE)
![Version](https://img.shields.io/badge/version-2.9.3-2f6f4f?style=flat-square)
![Upstream](https://img.shields.io/badge/upstream-Ebony--Vinyl%2Fdsh--our--free--model-4b6fff?style=flat-square)

面向 **DeepSeek Harness（DSH / DSH NEXT）** 与独立本地运行时的多模型聚合及通道接入插件。  
本仓库为基于上游 [Ebony-Vinyl/dsh-our-free-model](https://github.com/Ebony-Vinyl/dsh-our-free-model) 的个人维护分支，在同步上游核心架构的基础上，持续维护 WorkBuddy / CodeArts 通道、Qoder 实时目录探测、运行时稳定性修复及精简前端界面。

</div>

---

## 仓库定位与分支说明

- **维护仓库**：[tom613951/dsh-our-free-model](https://github.com/tom613951/dsh-our-free-model)（当前版本 `2.9.3`，基于上游提交 `38e70ee`）
- **运行形态**：
  - **DSH 插件宿主**（`index.js` / `client.js`）：作为 Cordis 插件挂载至 `dsh` / `DSH NEXT`，无需修改宿主内核即可暴露模型适配器与控制面板（`/api/our-free-model/*`）。
  - **独立本地服务**（`packages/standalone`）：可脱离 DSH 独立运行，提供兼容 OpenAI Chat Completions、OpenAI Responses 与 Anthropic Messages 的本地 HTTP 网关及独立管理后台。

---

## 相对上游的主要维护内容

1. **完整保留并修复 WorkBuddy / CodeArts 通道**
   - 保留 `CodeArts`（华为云）、`WorkBuddy 国内版`（`copilot.tencent.com` / CodeBuddy 端点）与 `WorkBuddy 国际版`（`workbuddy.ai`），共计 **13 个内置账号接入通道**。
   - 补充 `WorkBuddy 国际版` 会话保活心跳机制。
   - 修复 `CodeArts` 流式响应中混入 `502 Bad Gateway` HTML 或网络超时（`ChannelNetworkError` / `TimeoutError`）时的错误分类与可重试判定，避免误判渠道不可用。
2. **Qoder / Qoder CN 实时目录探测与 UMID 适配**
   - 通过内置 WASM 签名模块（`vendor/channel-pack/qoder-auth-wasm.wasm`）调用 `qodercontext_prepareRequest` 实时拉取远程可用模型清单，替代静态模型快照。
   - 集成 UMID 自动获取与本地缓存机制，并完善 `HungerG`（`hmodel`）实时配额与免费额度展示。
3. **`pnpm` 硬链接安装兼容性修复**
   - 修复 `src/plugin-platform/artifacts/index.mjs` 与 `src/plugin-platform/production-bundle.mjs` 中对随包只读文件（`consumer/`、`packages/plugin-sdk/`、`vendor/ofm-native/`）强制校验 `stat.nlink === 1` 的问题，解决 **DSH NEXT** 默认 `pnpm` 内容寻址硬链接安装下启动报 `ARTIFACT_VERIFIER_FILE_UNSAFE` 导致插件未加载的故障；同时继续保留祖先与文件符号链接拒绝、字节长度核对及 SHA-256 锁清单校验，并保持运行时私有存储目录的 `nlink === 1` 严格边界。
4. **控制面板精简**
   - 剔除内置第三方中转站推广入口、外部推荐项目页（`picks`）与高开销视觉模糊/特效，保留 **12 个核心功能标签页**，保持页面结构简洁与交互流畅。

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
- **Token 优化与本地应答**：内置基于 RTK 规则的 `tool_result` 上下文压缩、可选提示词精简模式（`caveman` / `ponytail`，默认关闭），以及 5 类本地直答逻辑。

### 3. 本地多协议网关与安全边界

- **多协议端点**：统一暴露 `/v1/chat/completions`、`/v1/responses`、`/v1/messages`（Anthropic Messages）、`/v1/messages/count_tokens` 与 `/v1/models`。
- **局域网中继隔离**：渠道网关默认绑定回环地址，可选启用受控局域网转发中继，使用独立签发与可轮换的中继密钥，原始上游凭据不离开宿主进程。
- **扩展运行平台（`src/plugin-platform`）**：消费锁定原生扩展包 `vendor/ofm-native`（内置 22 个 F06 校验包：18 Provider、3 Middleware、1 Tool），支持 Worker 隔离与权限声明校验。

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
npm run build:standalone-ui -- --check
npm run build:channel-pack -- --check
npm run build:legacy-payload -- --check

# 离线回归测试（contributor 模式）
node scripts/test-all.mjs --mode contributor

# 插件平台硬链接与运行时测试
node --test src/plugin-platform/tests/pnpm-hardlink-package.test.mjs src/plugin-platform/tests/runtime.test.mjs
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
