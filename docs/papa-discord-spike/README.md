# PAPA Discord Split Agent — Spike

> 1 週 spike，把「組織者用 Discord 處理聚會分帳，輸出可貼 LINE 的 PNG」端到端跑通。
> 不接 LIVE LINE bot（v1.1）。長輩端透過組織者轉貼。

## TL;DR

```
組織者在 Discord PAPA bot channel
    丟收據圖 / LINE 對話截圖 / 文字（「阿公那桌 6 人每人 250 小孩半價」）
        ↓
    TitanAgent (openab) broker → spawn Claude Code (ACP backend)
        ↓
    Claude 看圖 + 抽資料 → 缺資訊？開 thread 回問
        ↓
    呼叫 3 個 ACP tool（見下）→ Django API 算錢
        ↓
    回傳 PNG 結算圖到 Discord
        ↓
    組織者複製 PNG → 貼到家族 LINE 群組給長輩看
```

## 範圍

### 做
- Discord bot 在家族專屬 server 收訊息（TitanAgent 既有 `src/discord.rs`）
- Claude Code ACP backend 處理 vision + reasoning
- 3 個 pangcah tool 透過 MCP server 暴露給 Claude
- PNG 結算圖（誰應付/應收、付款狀態、活動名稱）
- fixture-based 測試（不需 Discord live）

### 不做（v1.1+）
- LINE bot LIVE 接入（quota 用完，改 PNG 手動轉貼）
- 連結註冊流程（產品題，待 Blake 釐清）
- 中文手寫收據 vision
- 權限細粒度控制（fixture 預先把 agent user 加到 event.managers）
- 長期家族帳本、Dashboard、政府結報

## 架構決策

| 項目 | 決定 | 理由 |
|---|---|---|
| Agent infra | TitanAgent / openab | Blake 2026-05-13「方向朝跟 openab 結合」 |
| 入口通道 | Discord | LINE quota 本月用完，改 PNG 手動貼 |
| Vision | Claude Code ACP 原生 | TitanAgent `src/media.rs` 已處理 base64 |
| 分帳算法 | Django `/api/expenses/{id}/auto_split/` | 已對外，Agent 不重算 |
| 輸出 | PNG，不是 Excel | LINE 貼 PNG 體驗好過貼連結 |
| Service account | `role=USER` + fixture setup 加 `event.managers` | 避免「只有超管才跑得通」假性成功 |

## 3 個 ACP Tool

定義在 `backend-django/papa_agent/tools.py`（spike 期間放 stub，實際走 MCP server 接 Django）。

| Tool | 目的 | 後端 |
|---|---|---|
| `pangcah_create_expense` | 建立支出記錄 | `POST /api/expenses/` |
| `pangcah_auto_split` | 觸發分帳算法 | `POST /api/expenses/{id}/auto_split/` |
| `pangcah_render_summary_png` | 產出結算 PNG | NEW endpoint，spike 內實作 |

## Persona

`.agents/mei-changsu/SYSTEM_PROMPT.v2.md` 是給 Claude Code 的 system prompt。
包含：role 定義、文化詞彙映射、messy 自然語言處理規則、tool calling 鐵律、few-shot 案例、Discord 輸出風格、權限邊界。

## 1 週時程

| Day | 任務 |
|---|---|
| 1 | TitanAgent 起 PAPA deployment（Discord bot token、Claude Code backend）；MCP server scaffold |
| 2 | 實作 `pangcah_create_expense` + `pangcah_auto_split`（接 Django REST）|
| 3 | 實作 `pangcah_render_summary_png`（用 PIL 或 matplotlib） |
| 4 | fixture script：建測試 event、加 service account 到 managers、跑端到端 |
| 5 | 真實 fixture 測（含「阿公那桌 6 人每人 250 小孩半價」這類 messy 輸入） |
| 6-7 | 緩衝；註冊 flow 釐清後可前置 |

## 驗收標準 (Definition of Done)

組織者在 PAPA Discord channel 丟一張收據圖 + 一句「阿公那桌 6 人每人 250 小孩半價」
→ Agent 開 thread 回問 @mention 補齊資訊
→ 補齊後 5 分鐘內 bot 回 PNG 結算圖
→ 組織者把 PNG 貼 LINE 家族群，長輩能看懂誰該付/該收多少

## Spike 階段不負責

- 帳號註冊機制（產品題）
- 長期帳本同步
- 多 event 並發
- LINE LIVE bot
- 中文手寫收據

## 參考

- 戰略 doc：`docs/papa-discord-spike/INVESTIGATION.md`
- Persona prompt：`.agents/mei-changsu/SYSTEM_PROMPT.v2.md`
- Tool stubs：`backend-django/papa_agent/tools.py`
- TitanAgent infra：`/workspace/TitanAgent`（外部，本 PR 不動）
