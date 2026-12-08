# Cycle

全球宏观看板（静态 SPA）：经济周期 · 美/中宏观 · 恐慌贪婪 · 新闻 · 日历 · 关系归因 · 浏览器端 Agent。

**在线：** https://jon-hao.github.io/Cycle/

## 功能

- **Header**：国家（美 / 中）、语言（简中 / 繁中 / EN）、浅深色
- **Footer**：数据 · 新闻 · 日历 · 关系 · 见闻
- **数据页**
  - **经济周期**：增长 × 通胀四象限体制（多月平滑）+ 弹窗历史曲线与 AI 解读
  - 恐慌贪婪仪表；利率 / 通胀 / CPI / PPI；美、中增长与信用指标
- **新闻页**：金十重要快讯（按国家过滤，保留榜单名次）
- **日历页**：日 / 周；高/中影响数据；美股休市 / 四巫日
- **关系页**：标的驱动归因（盈利 / 估值 / 资金 / 其余 四柱 + 贡献占比与时段）
  - 行情源为 Yahoo 连续合约（如 `ES=F`）；中文界面展示为 `ESmain` 等主连写法
- **见闻页**：宏观叙事卡片
- **Agent**（底部 AI）
  - 本地 WebLLM；报价 / 驱动分析 / 通用问答（联网检索）
  - 文生图（GrexLabs，失败回退 Pollinations）；点击可放大、复制、下载
  - 多会话本地持久化：新建 / 清理 / 删除对话

## 架构原则

静态页负责 UI / WebLLM / 本地会话；业务数据经共用后端 API（`js/config.js` 的 `apiBase` + `app: "cycle"`）。

| 场景 | 典型请求 / 能力 |
|------|-----------------|
| 打开 **数据** | `macro` + `feargreed` |
| 打开 **新闻** | `news` |
| 打开 **日历** | `calendar` |
| 打开 **关系** | `assets`（search / history） |
| Agent 联网问答 | `search`（按需） |
| Agent 生图 | 浏览器直连图床 API（不经 HApi） |
| Agent 会话 | `localStorage` 多线程（未登录不写线上 DB） |

浏览器本地 WebLLM 不经过后端。关系页标的代码对行情接口用 Yahoo 符号；展示层可映射主连别名。

## 本地大模型

默认 **WebLLM + Qwen2.5**（WebGPU）。无 WebGPU 时回退通俗简版。  
Agent 默认按通用助手接题；报价 / 驱动分析走专用路径；生图与指代句会带上当前会话上下文。

## 本地预览

```bash
python3 -m http.server 5174
# http://localhost:5174
```

需已配置 `apiBase`。推送到 `main` 即由 GitHub Pages 发布。
