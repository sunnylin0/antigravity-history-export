# Releases 變更紀錄

## [1.1.0] - 2026-05-27

### 修正與新增功能
- **支援 Antigravity IDE 目錄對接**：
  - 新增對新版 `antigravity-ide` 目錄 (`~/.gemini/antigravity-ide`) 的讀取支援，同時保留舊版 `antigravity` 目錄的相容性。
  - 將硬編碼的單一目錄，升級為多目錄 `AG_DIRS` 遍歷搜集機制。
- **對話合流 (Merge Conversations)**：
  - 重構 `gatherConversations` 函式，自動遍歷所有潛在的新舊對話儲存路徑，合併並去重對話 ID。
  - 自動跨新舊目錄讀取物理檔案以獲取對話最後修改時間。
- **改進 info 診斷指令**：
  - 重構 `ag info` 指令，遍歷顯示每個已探索儲存目錄的個別對話數量（Active 與 Archived），並列印大總計（Grand Total）。
