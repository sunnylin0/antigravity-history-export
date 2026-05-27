# ag-export (繁體中文)

本地導出 Antigravity AI 對話紀錄，並內建隱私去識別化功能。

> [!IMPORTANT]
> **Antigravity 有 100 條對話的儲存限制。** 活動中的對話儲存在 `~/.gemini/antigravity/conversations/`（最高 100 條），達到上限後，舊對話會移至 `~/.gemini/antigravity/implicit/`（最高 100 條）。超過 200 條後，舊資料將會被**永久刪除**且無法恢復。**請定期導出以防資料遺失。**

## 功能特色

- **TypeScript 重製**：快速且穩定的 Node.js 實作。
- **一鍵導出**：完整抓取所有 Antigravity 對話（包含活動中與已歸檔）。
- **自動偵測**：支援 macOS 與 Windows 上的 LanguageServer 進程自動偵測。
- **雙重輸出**：同時生成原始版本與去識別化版本。
- **隱私去識別化**：自動過濾 API Key、密碼、Email、IP、路徑等敏感資訊（基於 Regex 與香農熵分析）。
- **音效監控**：支援在背景監聽 Allow/Deny 提示並發出聲音提醒。

## 安裝方式

```bash
pnpm install
pnpm build

# 安裝至全域 (使用連結模式)
pnpm install -g .

# 查看全域安裝的套件
pnpm list -g --depth=0

# 移除全域安裝的套件
pnpm remove -g antigravity-history-export
```

## 快速入門

```bash
# 1. 初始化設定 (或 node dist/cli.js init)
ag init

# 2. 導出對話 (使用 --current 可僅導出目前專案對話)
ag export -o ./my_export

# 3. 顯示儲存與連線資訊
ag info

# 4. 列出對話列表 (使用 --current 可進行過濾)
ag list

# 5. 啟動音效監控 (偵測 Allow/Deny 提示並播放音效)
ag monitor
```

## 導出選項

```bash
# 跳過去識別化 (僅保留原始版)
ag export -o ./output --no-redact

# 僅導出去識別化版本
ag export -o ./output --redact-only

# 排除歸檔 (implicit) 對話
ag export --no-implicit

# 手動指定埠號與 Token (若自動偵測失敗)
ag export --port 63400 --token <csrf_token>
```

## 輸出結構

```
output/
├── original/              ← 原始對話 (Markdown + JSON)
├── redacted/              ← 隱私安全版 ([REDACTED] 與匿名化使用者)
└── export_report.txt      ← 導出報告摘要
```

## 授權條款

MIT
