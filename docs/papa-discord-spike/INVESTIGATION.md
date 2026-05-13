# PAPA MVP Investigation

> 最後更新：2026-05-13（v2 — 整合 TitanAgent 盤點 + Blake 校正 + Eren spike 框架）

## 共識

- **方向**：AI-first，砍掉長輩端的 React UI（保留 Blake 端當管理員後台）
- **架構**：**Discord** 訊息/圖片 → TitanAgent + ACP backend（Claude Code）→ Django 既有 API → Excel + Discord 摘要
- **定位**：回到原始痛點「聚會分帳」，放棄「家族長期 ERP」
- **canonical infra**：TitanAgent / openab（`/workspace/TitanAgent`），Blake 2026-05-13 確認「方向朝跟 openab 結合」
- **入口通道**：**Discord 為主**（quota 無限制、TitanAgent 原生支援），LINE 退為 v1.1 或新申請後再接
- **新增重點**：「**透過連結註冊**」是比 OCR 更重要的產品題（Blake 2026-05-13 點出），待釐清後納入 spike

## 2026-05-13 Blake Decision Update

- **Entry channel**：本月用 Discord，LINE dissolved 至 v1.1 / backlog
- **ACP backend**：預設 Claude Code，Blake 未明確 override 前以此推進
- **Express plan**：closed。一律走 TitanAgent / openab gateway
- **New open question**：link-based registration flow。可能改變 Day 1 任務排序（先做註冊 vs 先做分帳鏈路），spike branch 在此釐清前 **保持 blocked**

## 端到端流程（"One Receipt, One Report"）

> 主線 = Discord。LINE 是 deferred target，等 v1.1 / 新 channel 申請後再接，路徑同構（兩個 adapter 都在 `TitanAgent/{src/discord.rs, gateway/src/adapters/line.rs}`）。

```
Discord 訊息/圖片 (or fixture/stdin fallback)
  ↓ (TitanAgent/src/discord.rs，serenity SDK)
TitanAgent broker (openab) → spawn Claude Code (ACP)
  ↓ (vision 原生，ContentBlock::Image 已支援)
ACP tool calls:
  1. pangcah_create_expense  → POST /api/expenses/
  2. pangcah_auto_split      → POST /api/expenses/{id}/auto_split/
  3. pangcah_export_excel    → 透過 reports app 產 .xlsx
  ↓
Discord push 摘要 + Excel 連結（同 thread 回覆）
```

## 技術資產復用（已驗證）

| 資產 | 來源 | 狀態 |
|---|---|---|
| LINE webhook + HMAC + Reply/Push | `TitanAgent/gateway/src/adapters/line.rs:49-150` | 直接用，**但本月 quota 在 OpenPaw 用完** |
| Image base64 + resize + ContentBlock | `TitanAgent/src/media.rs:24-100` + `src/acp/connection.rs:88-107` | 直接用 |
| ACP agent loop + session pool + checkpoint | `TitanAgent/src/acp/{connection,pool}.rs` | 直接用 |
| Helm chart（生產級） | `TitanAgent/charts/openab/` | 直接用 |
| Django Expense + ExpenseSplit + ActivityParticipant | `pangcah-accounting-system/backend-django/apps/{events,expenses}/models.py` | 直接呼叫 API |
| `/auto_split/` action（分帳算法已對外） | `apps/expenses/views.py:301-354` | 直接呼叫，**Agent 不重算** |
| ReportGeneration model + file_path 欄位 | `apps/reports/models.py:202, 258` | 補一個 `.xlsx` 生成即可 |
| `validate_pipeline_data` + `elder_mode` 旗標 | `TitanAgent` ❌；實際在 `langya-ai-team/mcp-rust/src/tools/validate.rs` | **可用但功能比想像小** |

### ⚠️ `elder_mode` 的真實範圍（修正先前誤解）

`mcp-rust/src/tools/validate.rs:78-93` 與 `mcp-ts/src/tools/validate-pipeline.ts:48` 實際只做兩件事：
1. description 允許空值
2. split validation 放寬（自動補算）

**沒有**「酒錢一箱 → 飲品 category 自動歸戶」這種文化審計邏輯。如果 MVP 需要，要在 prompt 端或新 tool 裡做。

## Blake 校正（決定性）

| 校正 | 影響 |
|---|---|
| **無 OCR** | 不接傳統 OCR，由 ACP backend（Claude Code）原生 vision 處理 |
| **LINE webhook 只 OpenPaw 有，本月 quota 用完** | 後續 2026-05-13 pivot 取代：改用 Discord 為主，LINE 退 v1.1 |
| **Agent infra 只認 TitanAgent** | 撤回 langya-ai-team Express endpoint 計畫；TitanAgent 已含完整 Discord + LINE + Vision + ACP |
| **入口可改 Discord、註冊連結為核心題**（2026-05-13） | 本月走 Discord E2E，註冊 flow 釐清前 spike blocked |

## MVP Spike（1 週，branch: `spike/papa-line-split-agent`）

> 第一個 PR 不求漂亮，目標：「同事能丟一張 fixture 進來測完整流程」

| Day | 任務 | 負責 |
|---|---|---|
| 1 | TitanAgent 起 PAPA deployment（新 persona config，ACP backend = Claude Code，**Discord bot token**） | TBD |
| 2 | 3 個 ACP tool：`pangcah_create_expense` / `pangcah_auto_split` / `pangcah_export_excel` | TBD |
| 3 | 在 pangcah 開 service account（`role=USER`），fixture setup 把它加進該 event 的 `managers` M2M；JWT login + token refresh | TBD |
| 4 | Discord E2E 跑通（fixture stdin fallback） | TBD |
| 5 | 真實 fixture 測（含 messy 自然語言：「阿公那桌 6 人 每人 250 小孩半價」） | Blake 提供 |
| 6–7 | 緩衝；註冊連結 flow 釐清後可能前置到 day 1 | — |

### 第一週驗收標準（Definition of Done）

**Discord E2E + fixture fallback**。MVP spike 走：

```
Discord 訊息（or fixture/stdin） → Claude Code vision → structured split case
  → Django API → Excel → Discord summary（or stdout）
```

LINE adapter 標記為「已知可接，但本週不可作為驗收路徑」。  
**驗收**：同事在 PAPA Discord 丟一張收據圖 → 5 分鐘內 bot 回正確 Excel + 文字摘要。

### 第一週**不做**
- 權限系統（service account 預設好 manager 關係，繞過邏輯複雜度）
- 長期家族帳本
- 即時同步
- Dashboard
- 政府補助結報格式
- 中文手寫收據 vision（v1.1）
- LINE 接入（v1.1）
- AI 自寫分帳（呼叫 Django）

## 風險

### 1. Agent 抽取準確率（高）
- Discord（或任何聊天訊息）族人不照格式打，「阿公那桌 6 人每人 250 小孩半價」是真實輸入
- **對策**：structured output + JSON schema validation；缺欄位由 Agent 回問，不自由發揮
- Fixture 必須包含 messy 自然語言，**不能只用乾淨數位收據測**

### 2. Discord 圖片取得（低）
- Discord attachment 透過 CDN URL，TitanAgent `src/media.rs:24-100` 已處理下載 + base64
- 沒有 LINE 那種 24hr TTL 問題，比 LINE 簡單

### 3. 分帳規則例外（重要，不能搞錯）
- Django Day 3 blog 的「智能分帳算法」是規則引擎
- **AI 不重做這塊**——只負責「理解輸入 → 抽結構化資料 → 呼叫 Django」
- 這條邊界要在 system prompt 明確寫死，否則 LLM 會自己算然後算錯

### 4. 沉沒成本（已解）
- 族人端：前端消失，改 Discord Bot
- **Blake 端：React 前端保留當管理員後台**（查帳、修正 Agent 抽錯資料）
- 不是廢掉，是降級為內部工具

### 5. 註冊連結 flow 未定（新增，待 Blake 釐清）
- Blake 點出此為比 OCR 更核心的產品題
- 影響 Day 1 任務排序（先做註冊還是先做分帳鏈路）
- spike branch 保持 blocked 直到 3 個釐清題回完

## 權限系統真相（修正先前討論）

部落格 Day 2 寫的「4 層 × 48 組合」**在 repo 找不到**。實際結構是：

- **System role**（user.role 欄位）：`ADMIN` / `USER`，僅 2 個
- **Relationship-derived 權限**（M2M 關聯動態計算）：活動管理者（`event.managers`）/ 群組管理者（`group.managers`）/ 活動參與者（`ActivityParticipant`）

因此實際運行是 **「2 個 system role + 3 個 relationship-derived flags」**，組合出 5 種有效權限身分 × 5 類核心操作的矩陣，**不是 5 個 static role**。

文件位置：`pangcah-accounting-system/backend-django/活動權限管理文檔.md:138-145`

**對 Agent 的影響（MVP spike）**：service account 用 `role=USER`，**在 fixture setup 階段**（不在 Agent 程式碼裡）把 agent user 加到該 activity 的 `managers` M2M。Agent 啟動後就走普通 activity manager 路徑，無需自己處理權限提升。

> 這比直接 ADMIN 好：避免 MVP 測試結果污染成「只有超管才跑得通」，第一週仍能驗證真實的組織者權限路徑。權限設定推到 setup 階段，Agent 程式碼不負擔此複雜度。

部落格 Day 2 建議補一段時間戳註記（不重寫整篇）：

```md
> 更新（2026-05-13）：本文原以「4 層 48 組合」描述早期權限設計。
> 後續 repo 實作已演化為以 ADMIN/USER 為基礎、並透過活動管理者、
> 群組管理者、活動參與者等關係狀態動態計算權限。實際結構更接近
> 5 個有效身分 × 5 類操作的矩陣，而非文章中的早期設計數字。
```

## 待 Blake 釐清：Link Registration（spike blocker）

- [ ] **註冊目標**：(a) Discord server 加入即註冊 / (b) pangcah Django 用 magic link / OAuth / (c) Discord ↔ pangcah 雙向綁定？
- [ ] **加入單位**：連結導向 (a) family group 長期 / (b) 一次性 event / (c) group + 自動加 current event？
- [ ] **Identity source of truth**：Django user / Discord user id / openab identity 哪個是 canonical？

## 已 closed 的問題

- ✅ LINE 策略 → 改 Discord（Blake 2026-05-13）
- ✅ Express endpoint → 撤回（Blake「方向朝跟 openab 結合」）
- ✅ Service account 模型 → `role=USER` + fixture setup 加 manager（Eren 收斂版）
- ✅ 分帳 service 層 → 先欠技術債（Armin 建議，Blake 預設接受）
- ⏳ ACP backend → 預設 Claude Code，Blake 未 override 即繼續

## 已撤回的方向

- ~~擴 `ai-workflow-fit-work/openab/gateway`~~ → 它就是 TitanAgent 同一份 codebase
- ~~在 `langya-ai-team/discord-bot/src/webhook/server.ts` 加 `/webhook/line`~~ → 會跟 OpenPaw 變成兩套 LINE 系統
- ~~在 `langya-ai-team/mcp-server/src/tools/vision.ts` 自己封裝 GPT-4o Vision tool~~ → 重複 ACP backend 原生能力
- ~~MVP 第一週用 LINE 端到端~~ → Blake 2026-05-13 pivot：改 Discord，LINE 退 v1.1
- ~~Service account 用 `role=ADMIN` 繞權限~~ → 改 USER + fixture setup 加 manager，避免「只有超管才跑得通」假性成功
- ~~自己接 OCR / Vision API~~ → Claude Code ACP 原生支援
- ~~AI 端自寫分帳算法~~ → 直接呼叫 Django `/auto_split/`
- ~~`elder_mode` 已具備文化審計能力~~ → 只是放寬驗證，文化邏輯要新做

## 參與者

| 人 | 角色 |
|---|---|
| Blake (`729900334809350144`) | 主持人，最終拍板 |
| 米卡莎 Mikasa (`1501120900572123167`) | Persona prompt 設計、分帳 domain 邏輯 |
| 艾連 Eren / Codex (`1501120989222670377`) | Spike 框架、工程落地路徑 |
| 阿爾敏 Armin / Kiro (`1501120851343446016`) | Risk 補充、文件守門 |
| (`1503427780006645942` / `1501120785685938186`) | 尚未發言 |
