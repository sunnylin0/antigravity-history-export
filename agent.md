# 🚀 Project Blueprint: antigravity-history-export

## 1. 核心技術棧 (Multi-Stack Details)
- **Runtime**: Node.js (v18+)
- **Languages**: TypeScript
- **Key Libraries**:
    - `commander`: CLI 框架
    - `chalk`: 終端機美化
    - `axios`: API 調用（gRPC-Web over JSON）
    - `conf`: 持久化設定管理
- **Databases**: 無直接數據庫，讀取 Antigravity 本地 Protobuf (`.pb`) 檔案並透過 API 獲取對話內容。

## 2. 專案架構 (Architecture)
```text
C:.
|   .gitignore
|   package.json   # 專案定義與 scripts
|   tsconfig.json  # TS 編譯設定
|   README.md
|   
+---src            # TypeScript 原始碼
|       api.ts         # 負責與 Antigravity LanguageServer API 通訊
|       cli.ts         # Commander CLI 指令定義 (init, export, list, info)
|       discovery.ts   # 自動偵測運行中的 Antigravity 進程與埠號 (macOS/Windows)
|       formatters.ts  # Markdown 與 JSON 格式化輸出
|       parser.ts      # 解析對話步驟為結構化訊息
|       redactor.ts    # 隱私去識別化邏輯 (Regex + Shannon Entropy)
+---dist           # 編譯後的 JavaScript (由 tsc 生成)
\---legacy_python  # 原始 Python 版本備份
```

## 3. 開發規範與禁忌 (Project-Specific Rules)
- **Privacy First**: 核心功能為隱私去識別化。修改 `src/redactor.ts` 時需確保不洩漏密鑰、路徑、Email 等敏感資訊。
- **Cross-Platform**: `src/discovery.ts` 需支援 macOS (`lsof`, `pgrep`) 與 Windows (`netstat`, `powershell`)。
- **API Safety**: 使用 `httpsAgent` 並設定 `rejectUnauthorized: false` 以處理本地 HTTPS 自簽署證書。
- **Modern TS**: 使用 ESM (ES Modules) 類型，`package.json` 需包含 `"type": "module"`。

## 4. 關鍵入口與指令
-  **安裝與編譯**: `pnpm install && pnpm build`
  + 安裝至全域: `pnpm install -g .`
  + 查看全域安裝的套件: `pnpm list -g --depth=0`
```
    C:\Users\ESAO_NB27\AppData\Local\pnpm\global\5
│
│   dependencies:
└── antigravity-history-export@link:../../../../../../../github/antigravity-history-export
```
  + 移除全域安裝的套件: `pnpm remove antigravity-history-export`

- **初始化設定**: `ag init` (或 `node dist/cli.js init`)
- **導出對話**: `ag export` (使用 `--current` 可僅導出目前專案對話)
- **顯示資訊**: `ag info`
- **對話列表**: `ag list` (使用 `--current` 可僅列出目前專案對話)
- **音效監控**: `ag monitor` (偵測 Allow/Deny 提示並播放音效)

## 5. 技術細節與原理 (Technical Details)
這個專案使用的核心技術主要是 Protocol Buffers (Protobuf) 與 gRPC-Web API。以下是針對這些技術及其應用的詳細說明：

1. *.pb 檔案：Protocol Buffers (Protobuf)

- 技術本質：由 Google 開發的一種輕量級、高效的二進位序列化結構。它比 JSON 或 XML 更小、更快且更節省空間。
- 在本專案中的應用：Antigravity IDE 將對話紀錄（Trajectories）以二進位格式儲存在本地目錄（~/.gemini/antigravity/conversations）。這些檔案包含了對話的完整原始數據，專案透過掃描這些檔案來確認哪些對話存在。
2. API 專案：gRPC-Web over JSON
- 技術本質：這是一個本地運行的服務（LanguageServer），透過 HTTPS 提供接口。它使用了 gRPC-Web 協議，但專案中採用了 JSON 編碼方式來與其通訊（透過 Connect-Protocol-Version: 1 標頭）。
- 在本專案中的應用：
    - 動態偵測：透過系統指令（如 Windows 的 netstat 或 powershell）自動尋找正在運行的 IDE 進程及其監聽的埠號。
    - 即時獲取：直接從 IDE 內存獲取最新的對話標題、步驟（Steps）與元數據，這比單純讀取 .pb 檔案能獲得更豐富的資訊。
3. 綜合應用場景
- 結合以上技術，此工具實現了以下應用：
    - 1. 數據備份與遷移：Antigravity 有 100 條對話的儲存上限，超過後會自動刪除。此工具能將這些資料「落地」為易讀的 Markdown 或 JSON 格式。
    - 2. 隱私去識別化（Redaction）：在導出過程中，利用正則表達式與香農熵（Shannon Entropy）演算法，自動偵測並屏蔽 API Key、密碼、路徑等敏感資訊，讓導出的紀錄可以安全地分享給他人或用於技術研究。
    - 3. 跨專案管理：透過讀取 API 中包含的 Workspace URI，實現您之前提到的「僅導出當前專案對話」的功能。
- **Protobuf (.pb)**: Antigravity IDE 本地使用 Protocol Buffers 二進位格式儲存對話軌跡（Trajectories）。本專案透過掃描這些檔案來標識對話。
- **LanguageServer API**: 專案透過 HTTPS 與本地運行中的 LanguageServer 進行通訊。雖然底層是 gRPC-Web 協議，但專案中採用了 JSON 編碼方式來與其通訊（透過 Connect-Protocol-Version: 1 標頭）。
- **核心應用**:
    - **資料持久化**: 繞過 IDE 內部的對話數量限制。
    - **隱私去識別化**: 在導出過程中利用正規表達式與熵分析自動屏蔽金鑰與路徑。
    - **專案過濾**: 透過 API 獲取的 Workspace URI 實現精確的路徑過濾功能。

## 6. AI 協作備忘錄 (Context for Agent)
- `ag init` 會將預設路徑儲存於 `conf` 中，未來執行導出時若未指定 `-o` 則會自動使用該路徑。
- 導出邏輯包含 `original` 與 `redacted` 雙版本，方便使用者自行保留或公開分享。

## 7. Operational Instructions
排除目錄：`node_modules`, `dist`, `.git`, `legacy_python`, `*.pb`。

agent.md 已恢復至 TypeScript 版本。
