# 中生代恐龍物種典藏資料庫（純靜態 HTML + CSS + JavaScript）

收錄全球七大洲、橫跨三疊紀至白堊紀共 26 種代表性恐龍物種之繁體中文靜態單頁式網頁（SPA）資料庫。本專案完全採用純 HTML5、CSS3 與原生 JavaScript（ES Modules）撰寫，**不使用 TypeScript 或任何前端建置框架**，可直接透過 GitHub Pages 部署。

## 專案資料夾結構

```text
.
├── index.html               # 單頁式應用程式主入口（純 HTML）
├── css/
│   └── style.css            # 自然史典藏館樣式表（純 CSS）
├── js/
│   ├── data.js              # 26 種恐龍物種資料庫與時代/洲別資料（純 JS）
│   └── app.js               # SPA 路由、篩選檢索、時間軸、世界圖譜與體型比對邏輯（純 JS）
└── images/                  # 依分類演化支整理的恐龍圖片資料夾
    ├── hero/                # 首頁展覽廳主視覺圖版
    ├── theropods/           # 獸腳亞目（暴龍、棘龍、伶盜龍、羽王龍、冰脊龍等）
    ├── sauropods/           # 蜥腳下目（腕龍、梁龍、阿根廷龍、馬門溪龍、雷龍）
    ├── ceratopsians/        # 角龍與腫頭類（三角龍、戟龍、原角龍、腫頭龍）
    ├── thyreophorans/       # 裝甲亞目（劍龍、甲龍）
    └── ornithopods/         # 鳥腳亞目（副櫛龍、禽龍、埃德蒙頓龍、木他布拉龍）
```

## GitHub Pages 部署步驟（Deploy from a branch）

1. 將整個專案檔案推送（Push）至您的 GitHub 儲存庫（例如 `main` 分支）。
2. 前往 GitHub 儲存庫頁面的 **Settings** → 左側選單 **Pages**。
3. 在 **Build and deployment** 區段：
   - **Source** 選擇 **Deploy from a branch**。
   - **Branch** 選擇您推送程式碼的分支（例如 `main`）與資料夾 **`/ (root)`**，點擊 **Save**。
4. 等待約 1–2 分鐘後，即可透過 GitHub Pages 提供的網址瀏覽完整靜態網站。所有 CSS、JavaScript 與 `images/` 圖片路徑皆使用相對路徑（`./`），無需任何額外編譯步驟。
