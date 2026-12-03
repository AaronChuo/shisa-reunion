# 西薩搭搭路

幫西薩用積木搭一條路回到同伴身邊的益智遊戲。積木有重力、重心沒撐住就會倒，每一站的關卡都當場隨機產生。過關拿福氣幣，拿去扭蛋機收集 60 隻不同造型的西薩，每一隻都附一段可以念給孩子聽的沖繩小故事。

- **玩法**：14 個分區分五個等級，沿本島西海岸往北、東海岸往南，再出海到離島繞沖繩一圈（入門那霸市 → 初級美國村、讀谷村 → 進階恩納村、美麗海、古宇利島 → 高手沖繩山原、海中道路、中城城跡、南城市 → 大師首里城、久米島、宮古島、石垣島），每趟旅程五站；每區只帶一個新積木或機關，之後的站從學過的裡面隨機抽；每區有美術畫的場景，前兩站白天、第三四站黃昏、最後一站夜晚
- **積木與機關**：琉璃階梯、赤瓦塔、紅芋拱門、竹梯、跳跳貝、石拱橋、藤蔓、溜滑梯，可以轉方向的形狀積木金楚糕、石牆角、海灘陽傘、浪花；海膽、星砂、石門、漲潮
- **地方明信片**：每個地區三張插畫明信片，介紹當地的風景、文化和典故；過第一站拿到第一張，第 2、3 次走完再各拿一張，共 43 張（含沖繩）
- **開場畫面**：積木拼成的遊戲名稱、站在紅瓦屋頂上的兩隻西薩，配原創主題曲〈西薩搭搭路〉；新玩家「開始」、回來的玩家「繼續」
- **開場故事**：第一次玩時，用一本會動、會說話的小繪本認識主角西薩（シーサー，沖繩話的「獅子」）
- **扭蛋**：傳統、海洋、美食、祭典、動物、工藝、離島七個系列，圖鑑裡可以按「念給我聽」聽故事
- **西薩的家**：像貼紙書一樣佈置西薩住的紅瓦屋，擺飾和抽到的西薩拖到哪就貼在哪，去過的地區可以當背景；一台扭蛋機的西薩收齊後升級，再轉出 8 樣擺飾，共 56 樣
- **旁白與西薩的聲音**：開場故事、西薩故事和明信片用 Azure 台灣國語語音預先錄好，西薩說的話和關卡裡的提示用 Gemini 聲音設計的角色聲音，離線也能聽
- **三線音樂**：程式即時合成的三線，旅程裡播該區的沖繩民謠或原創曲；地圖、扭蛋機、圖鑑共用一個佇列，去過的地區的曲子會加進來；音效也用三線、太鼓、三板
- **用手玩扭蛋機**：拖福氣幣進投幣口、手指轉把手，玻璃罩裡的扭蛋會滾、會撞
- **不識字也會玩**：每個畫面一顆會呼吸的主要按鈕，配圖示；第一關有手指示範怎麼拖積木
- **大人設定**：第一次打開時選誰在玩（未滿 6 歲、6–11 歲、12 歲以上），決定提示和換題的多寡；玩久了提醒休息，還有進度備份碼，換裝置也能接著玩；可以清掉進度重新開始；匿名使用統計可以在這裡關掉；贊助連結也只放在這裡
- **PWA**：可以加到主畫面，沒有網路也能玩

線上試玩：<https://shisa-reunion.vercel.app>（iPad／iPhone 請用 Safari 打開 → 分享 → 加入主畫面）

發展計畫、架構、版權評估與路線圖：[docs/README.md](docs/README.md)

## 開發

需要 Node 22 與 pnpm 10。

```sh
pnpm install
pnpm dev          # 開發伺服器
pnpm test         # 單元測試（規則引擎、關卡產生、扭蛋與故事、存檔升級、字型涵蓋），約 2 秒
pnpm test:gen     # 生成全掃描（每個分區所有元素組合都生成一遍，依核心數平行跑）與新舊求解器對照
pnpm test:all     # 以上兩者
pnpm bench:gen    # 比較兩種生成方法的速度與關卡特徵，改生成器時要跑
pnpm bench:solver # 比較新舊求解器的速度
pnpm bench:sweep  # 用遊戲的時間預算依序生成全部組合，列出最慢的關卡
pnpm e2e          # 端對端測試（會先 build，使用本機的 Google Chrome）
pnpm lint         # Biome
pnpm typecheck
pnpm build        # 產出 dist/（含 service worker）
```

新增中文文字之後，執行 `pnpm fonts` 重建子集字型；改了會念出來的文字，執行 `pnpm voice` 重錄（旁白需要 `.env.local` 的 Azure 金鑰，西薩需要 Gemini 金鑰和 ffmpeg，見 `.env.example`；只重錄某一句用 `pnpm voice --again "<句子>"`）。漏跑的話單元測試會失敗。圖示改動後執行 `pnpm icons`。

## 使用統計

匿名、不用 cookie，送到工作室自架的 Umami「流域」（`AaronChuo/xiaokuang-watershed`），決策見 [ADR-0042](docs/adr/0042-anonymous-play-statistics.md)。

- `public/gauge.js`（水尺）是流域 repo 的 `kit/gauge.js` 的複本，要改請改那邊再複製過來；網站代號寫在 `index.html`
- 只在正式網址計數，預覽、本機與端對端測試不算；每筆都標上版本（Umami 的 tag）
- 大人設定裡可以關掉（這台裝置之後都不送）；瀏覽器送出 Global Privacy Control 時一律不送
- 自己的裝置不想算進去：用 `?notrack` 開一次遊戲（`?notrack=0` 恢復），效果和大人設定關掉一樣
- 看數字：在流域跑 `node scripts/umami.mjs report shisa-reunion`，或登入流域

畫面各算一次瀏覽：`/title` 開場畫面、`/map` 地圖、`/play` 關卡、`/gacha` 扭蛋機、`/dex` 圖鑑、`/house` 西薩的家、`/story` 開場故事。

事件（欄位與值在 `src/stats/gauge.ts` 的 `Events`）：

| 事件 | 什麼時候 | 欄位 |
| --- | --- | --- |
| `app_open` | 打開遊戲 | `age` 誰在玩（`little`／`kid`／`big`／還沒選 `none`）、`installed` 從主畫面打開 |
| `title_go` | 開場畫面的按鈕 | `as`：`new` 開始／`back` 繼續 |
| `age_pick` | 大人選了誰在玩 | `age`、`when`：`first` 第一次問／`change` 在大人設定改 |
| `story_end` | 開場故事關上 | `how`：`play` 看完去玩／`close` 中途關掉、`page` 停在第幾頁 |
| `run_start` | 出發 | `zone` 地區代號、`times` 這區已經走完幾次 |
| `stop_start` | 到了一站（換題不算） | `zone`、`stop` 第幾站（1–5）、`age`、`blocks` 積木數、`wait` 等關卡產生多久（`0-0.3s`／`0.3-1s`／`1-3s`／`3s+`） |
| `stop_clear` | 過關 | `zone`、`stop`、`age`、`took` 花多久（`0-30s`／`30-60s`／`1-2m`／`2-5m`／`5-10m`／`10m+`，只算這站在畫面上、遊戲在前景的時間）、`moves` 放了幾次、`undos` 上一步、`resets` 重來、`hints` 用掉的提示貝、`rerolls` 換題 |
| `stop_leave` | 這站沒過就回地圖 | 同 `stop_clear` |
| `run_end` | 走完一趟 | `zone`、`times` 這區走完幾次了、`opened` 開了幾個新地區 |
| `capsule_get` | 扭蛋掉出來 | `series` 系列、`round` 第幾輪、`item` 西薩或擺飾的 id |
| `capsule_keep` | 打開扭蛋之後 | `how`：`set_out` 出發／`wait` 等待／`keep` 先收著／`house` 放到家裡 |
| `machine_up` | 扭蛋機升級到第 2 輪 | `series` |
| `house_put` | 放進西薩的家 | `item` |
| `read_aloud` | 按「念給我聽」 | `on` 在哪張卡（`intro`、`reveal`、`place`、`upgrade`……） |
| `rest_remind` | 提醒休息 | `min` 設定的分鐘數 |
| `audio_set` | 切換聲音 | `what`：`sound`／`music`、`on` |
| `backup_save` | 備份進度 | `how`：`copy`／`file` |
| `backup_load` | 還原進度 | — |
| `start_over` | 重新開始 | — |
| `update_take` | 按「更新」換新版本 | — |
| `support` | 點贊助連結（流域各站共用的名字） | — |

## 版本

採用語意化版本，變更記錄在 [CHANGELOG.md](CHANGELOG.md)，每個版本打 `vX.Y.Z` tag。

## 授權

本作保留所有權利（見 [LICENSE](LICENSE)），repo 公開只供查看。字型等第三方素材依各自的授權，列在下方。

## 致謝

- 玩法靈感來自 SmartGames 的實體桌遊 Camelot Jr.（Raf Peeters 設計）。本作的美術、角色、關卡與文字皆為原創，與 SmartGames 無關
- 配樂：九首沖繩傳統曲的旋律都已是公共財，只取旋律、由程式即時合成，不用歌詞、編曲或錄音
  - 〈てぃんさぐぬ花〉〈赤田首里殿內〉〈谷茶前〉〈唐船ドーイ〉〈花ぬ風車〉〈安里屋ユンタ〉（旋律為宮良長包 1934 年改編版，他 1939 年過世）〈デンサー節〉（相傳為宮良里賢 1768 年所作）〈豊年の歌〉：旋律讀自 [mu-tech.org](https://www.mu-tech.org/) 免費 MIDI 的主旋律聲部
  - 〈久米阿嘉節〉：大城彦五郎編《琉球楽典 工工四》（1925），[琉球大學附屬圖書館數位典藏](https://shimuchi.lib.u-ryukyu.ac.jp/collection/sakamaki/hw5823102)（原件為夏威夷大學阪巻・宝玲文庫）；與明治期手抄本《工工四》（東京藝術大學附屬圖書館藏）逐格比對
  - 〈西薩搭搭路〉〈島風〉〈搭路小調〉〈石拱門〉〈夕陽海堤〉〈萬座毛〉〈海上的路〉〈東方的海〉是原創曲
- 字型：[源泉圓體 GenSen Rounded](https://github.com/ButTaiwan/gensen-font)、[Fredoka](https://fonts.google.com/specimen/Fredoka)，皆為 SIL Open Font License 1.1，授權檔見 `public/fonts/`

## 贊助

遊戲免費、沒有廣告。喜歡的話，歡迎到 [Portaly](https://portaly.cc/aaronchuo/support)（新台幣）或 [Ko-fi](https://ko-fi.com/aaroncho)（美元）贊助。
