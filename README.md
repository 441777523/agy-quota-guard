<div align="center">

<img src="./assets/logo.svg" width="76" height="76" alt="Quota Guard Logo" />

# Quota Guard (`agy-quota-guard`)

**Antigravity 调用前（PreInvocation）零扣费额度保护插件 —— 在发给大模型之前拦住「缓存过期全价重算」与「超 200K 阶梯高价」冤枉钱**

*零第三方依赖 · 跨平台（Windows / macOS / Linux）· 毫秒级检测 · 5 分钟二次重发自动放行*

<p>
  <a href="https://wool.softsky.site/?sort=new"><img src="https://img.shields.io/badge/SoftSky%20%E5%85%A8%E7%90%83%E7%BE%8A%E6%AF%9B%E7%BD%91-19200%2B%20%E5%85%8D%E8%B4%B9%20AI%2F%E4%BA%91%E8%B5%84%E6%BA%90-ff6b00?style=flat-square&logo=cloudflare&logoColor=white" alt="SoftSky 全球 AI & 云全免费资源雷达" /></a>
  <a href="https://www.npmjs.com/package/agy-quota-guard"><img src="https://img.shields.io/npm/v/agy-quota-guard?style=flat-square&logo=npm&label=npm&color=007ec6" alt="npm" /></a>
  <a href="https://github.com/441777523/agy-quota-guard/releases"><img src="https://img.shields.io/github/v/release/441777523/agy-quota-guard?style=flat-square&color=f59e0b" alt="Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/441777523/agy-quota-guard?style=flat-square&color=16a34a" alt="License" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/QQ%E4%BA%A4%E6%B5%81%E7%BE%A4-1103202551-12B7F5?style=flat-square&logo=tencentqq&logoColor=white" alt="QQ 交流群 1103202551" />
</p>

<p>
  <strong>中文</strong> · <a href="./README_EN.md">English</a> · <a href="./CHANGELOG.md">更新日志</a>
</p>

</div>

---

> [!TIP]
> ### 🔥 站长力荐 · 全球免费 AI & 云资源雷达：[**https://wool.softsky.site/?sort=new**](https://wool.softsky.site/?sort=new)
> 实时聚合全球 **19,200+** 条有效免费 AI 大模型 API、免绑卡额度、免费生图生视频、永久免费 VPS / GPU、纯净住宅 IP 与域名资源，每 10 分钟自动巡检去重！👉 立即白嫖：[**wool.softsky.site**](https://wool.softsky.site/?sort=new) ｜ 开源雷达仓：[**441777523/softsky-ai-free-radar**](https://github.com/441777523/softsky-ai-free-radar)

## 为什么需要 Quota Guard？

在 Antigravity 里连续写代码时，最容易悄悄烧光额度的两个坑：
1. **长对话停顿超 5 分钟后随手续发**：上下文已经堆到 **150K+ tokens**，去喝口水回来超过 Prompt Cache 5 分钟 TTL，再发一句「继续」会触发整段上下文**全价重算**。
2. **不知不觉冲进 200K+ 阶梯高价区 / 自动压缩态**：长对话一旦进入 `>200K` 或 `compressed` 自动压缩态，不仅单价跃升，还容易反复丢缓存。

**Quota Guard** 挂在 Antigravity 的 `PreInvocation` Hook 上，**在真正调用模型前拦截（0 token、0 扣费）**：

- **高危硬拦截（首次拦截，0 扣费）**：
  - 上下文 `≥ 150K` 且距上一轮停顿 `≥ 5 分钟`（缓存 TTL 过期）
  - 上下文 `≥ 150K` 且会话已进入自动压缩态（`compressed`）
  - 上下文 `≥ 200K`（进入阶梯高价区）
- **人性化放行**：提示建议开新对话或 `/compact`（`/compact` 永远放行）；如果你确实要续发，**5 分钟内再发一次**即自动放行，不会每轮烦你。
- **中危零消耗软提醒**：上下文 `≥ 150K`（缓存仍热时）或高价档模型（如 Hydrogen）跑 `≥ 100K` 上下文时，仅在界面插入轻量提醒条（0 token，10 分钟防抖）。
- **双源精准采集 + 毫秒级尾读**：同时读取 `activity_logs.db`（过滤子代理行与空 Token 行）与 `transcript.jsonl`（仅尾读最后 512 KB），Node 20 环境无 `node:sqlite` 时自动无缝降级为纯 `transcript.jsonl` 模式。

---

## 快速安装

### 方式一：通过 `agy plugin install` 一键安装（推荐）

```bash
git clone https://github.com/441777523/agy-quota-guard.git
agy plugin install ./agy-quota-guard
```

### 方式二：直接克隆到 Antigravity 插件目录

```bash
git clone https://github.com/441777523/agy-quota-guard.git ~/.gemini/config/plugins/quota-guard
```

Windows PowerShell：

```powershell
git clone https://github.com/441777523/agy-quota-guard.git "$env:USERPROFILE\.gemini\config\plugins\quota-guard"
```

安装后运行 `agy plugin validate ~/.gemini/config/plugins/quota-guard` 即可确认通过校验，无需手动改任何路径。

---

## 自定义阈值（可选）

复制 `hooks/quota-guard.config.example.json` 为 `hooks/quota-guard.config.json` 并按需调整（实时生效，无需重启）：

```json
{
  "highCtxTokens": 150000,
  "hugeCtxTokens": 200000,
  "cacheTtlSec": 300,
  "hydrogenWarnTokens": 100000,
  "bypassWindowMs": 300000,
  "warnCooldownMs": 600000,
  "transcriptTailBytes": 524288
}
```

---

## 自测

```bash
node --test tests/quota-guard.test.mjs
```

---

## 相关生态插件

- **[gemini-local-master-hub](https://github.com/441777523/gemini-local-master-hub)**：让网页/桌面/手机端 Gemini 直接操控本地电脑（53 工具）
- **[agy-ask-gemini](https://github.com/441777523/agy-ask-gemini)**：Antigravity 反向派单插件 —— 把重活甩给本地 Gemini Desktop 省额度
- **[agy-memory](https://github.com/441777523/agy-memory)**：Antigravity 跨会话持久记忆插件

交流 QQ 群：`1103202551` · License: [MIT](./LICENSE)
