// 照新需求重做推薦清單
// 讀 設定/學習需求.json，去 YouTube 搜尋、抓每支的長度與章節、逐支比對、收斂到 5 筆以內，
// 產出一份新的推薦清單（成品/推薦清單-vN.html）、一份驗收快覽（資料/驗收快覽.html），
// 並把新成品登記進 公司/公司資料.json。舊的清單版本一律保留，不覆蓋。
// 用法：node 程式/重做推薦清單.js
const fs = require("fs");
const path = require("path");

const 根 = path.join(__dirname, "..");
const 設定檔 = path.join(根, "設定", "學習需求.json");
const 成品夾 = path.join(根, "成品");
const 資料夾 = path.join(根, "資料");
const 公司檔 = path.join(根, "公司", "公司資料.json");

function 解碼(s) {
  return String(s)
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\")
    .replace(/\\n/g, " ")
    .replace(/\\t/g, " ");
}

function 秒轉(秒) {
  if (秒 === null || 秒 === undefined) return "長度未知";
  const 分 = Math.floor(秒 / 60);
  const 剩 = 秒 % 60;
  return 分 + ":" + String(剩).padStart(2, "0");
}

function 現在字() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

function 跳脫(s) {
  return String(s === null || s === undefined ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function 解析搜尋頁(html) {
  const 結果 = [];
  const 切 = html.split('"videoRenderer":{');
  切.shift();
  for (const 塊 of 切) {
    const id = (塊.match(/^"videoId":"([\w-]{11})"/) || [])[1];
    if (!id) continue;
    const 標題 = 塊.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    const 長度 = 塊.match(/"lengthText":\{[^}]*?"simpleText":"([\d:]+)"/);
    const 上傳 = 塊.match(/"publishedTimeText":\{"simpleText":"([^"]+)"/);
    const 頻道 = 塊.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    const 觀看 = 塊.match(/"viewCountText":\{"simpleText":"([^"]+)"/);
    if (!標題) continue;
    結果.push({
      編號: id,
      標題: 解碼(標題[1]),
      搜尋頁長度: 長度 ? 長度[1] : null,
      上傳提示: 上傳 ? 解碼(上傳[1]) : null,
      頻道: 頻道 ? 解碼(頻道[1]) : null,
      觀看提示: 觀看 ? 解碼(觀看[1]) : null
    });
  }
  return 結果;
}

async function 等(毫秒) {
  return new Promise((r) => setTimeout(r, 毫秒));
}

async function 抓網頁(url) {
  let 最後錯誤 = null;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          "accept-language": "zh-TW,zh;q=0.9,en;q=0.8",
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        }
      });
      const html = await res.text();
      if (res.ok && html.length > 10000) return html;
      最後錯誤 = new Error("HTTP " + res.status + "，回應只有 " + html.length + " 字");
    } catch (e) {
      最後錯誤 = e;
    }
    await 等(800 * (i + 1));
  }
  throw 最後錯誤 || new Error("抓不到");
}

async function 抓詳細(id) {
  const html = await 抓網頁("https://www.youtube.com/watch?v=" + id + "&hl=zh-TW");
  const pick = (re) => { const m = html.match(re); return m ? m[1] : null; };
  const 標題 = pick(/"title":"((?:[^"\\]|\\.)*)","lengthSeconds"/) || pick(/<meta name="title" content="([^"]*)"/);
  const 長度 = pick(/"lengthSeconds":"(\d+)"/);
  const 上傳日 = pick(/"uploadDate":"([^"]+)"/);
  const 觀看數 = pick(/"viewCount":"(\d+)"/);
  const 頻道 = pick(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/);
  let 說明 = pick(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
  說明 = 說明 ? 解碼(說明) : "";
  const 章節 = [];
  const 章節正則 = /"chapterRenderer":\{"title":\{"simpleText":"((?:[^"\\]|\\.)*)"\},"timeRangeStartMillis":(\d+)/g;
  let m;
  while ((m = 章節正則.exec(html)) !== null) {
    章節.push({ 標題: 解碼(m[1]), 起秒: Math.round(Number(m[2]) / 1000) });
  }
  章節.sort((a, b) => a.起秒 - b.起秒);
  if (!長度) throw new Error("這一頁沒有長度，可能被擋或影片不能看");
  return {
    編號: id,
    網址: "https://www.youtube.com/watch?v=" + id,
    標題: 標題 ? 解碼(標題) : null,
    頻道: 頻道 ? 解碼(頻道) : null,
    長度秒: Number(長度),
    上傳日,
    觀看數: 觀看數 ? Number(觀看數) : null,
    章節: 章節,
    說明
  };
}

function 有詞(文字, 詞) {
  const t = String(文字 || "").toLowerCase();
  const w = String(詞).toLowerCase();
  if (w === "for") return /(^|[^a-z])for([^a-z]|$)/.test(t) || t.includes("for 迴圈");
  return t.includes(w);
}

// 這個主題在影片裡連續講了幾秒（用章節時間戳推）：
// 從第一個講到主題的章節開始，往後算到第一個換題目的章節（break、continue、實作、作業、重點整理…）。
// 沒有章節就回 null，代表判斷不到，不會拿它當砍掉的理由。
function 主題連續秒(章節, 總長, 詞們) {
  if (!章節 || !章節.length) return null;
  let 第一個 = -1, 最後一個 = -1;
  章節.forEach((c, i) => {
    if (詞們.some((w) => 有詞(c.標題, w))) {
      if (第一個 < 0) 第一個 = i;
      最後一個 = i;
    }
  });
  if (第一個 < 0) return null;
  const 起 = 章節[第一個].起秒;
  let 訖 = 總長 || 章節[章節.length - 1].起秒 + 180;
  // 最後一個講到主題的章節之後，遇到換題目的章節才停；中間的 continue、break 小段不算中斷
  for (let i = 最後一個 + 1; i < 章節.length; i++) {
    if (/break|continue|巢狀|實作|作業|練習題|重點|總結|進階|預告|下一課|Q\s*&\s*A|結尾|心得/i.test(章節[i].標題)) {
      訖 = 章節[i].起秒;
      break;
    }
  }
  const 長 = 訖 - 起;
  return 長 > 0 ? 長 : null;
}

function 摘要章節(章節, 詞們, 最多 = 4) {
  if (!章節 || !章節.length) return [];
  const 命中 = 章節.filter((c) => 詞們.some((w) => 有詞(c.標題, w)) || /累加|實作|範例|應用|練習|作業|重點/.test(c.標題));
  const 用 = (命中.length ? 命中 : 章節).slice(0, 最多);
  return 用.map((c) => 秒轉(c.起秒) + " " + c.標題);
}

function 年份(上傳日) {
  if (!上傳日) return null;
  const y = Number(String(上傳日).slice(0, 4));
  return Number.isFinite(y) ? y : null;
}

function 讀設定() {
  let 設定;
  try {
    設定 = JSON.parse(fs.readFileSync(設定檔, "utf8"));
  } catch (e) {
    throw new Error("讀不到 設定/學習需求.json（" + e.message + "）。那是老闆自己改的檔，我不會替你重寫。");
  }
  const 缺 = [];
  if (!設定.主題) 缺.push("主題");
  if (!設定.要學會) 缺.push("要學會");
  if (!Array.isArray(設定.搜尋關鍵字) || !設定.搜尋關鍵字.length) 缺.push("搜尋關鍵字");
  if (!設定.好資料標準) 缺.push("好資料標準");
  if (缺.length) throw new Error("設定檔少了：" + 缺.join("、") + "。補好再按一次。");
  const 確認 = 設定.老闆確認方向 || {};
  if (!確認.時間 || !確認.一句話) {
    throw new Error("設定檔的「老闆確認方向」沒有時間或一句話。流程不能跳步：先跟你的 AI 分身確認這次要找什麼，把時間與一句話補進 設定/學習需求.json，再按一次。");
  }
  return 設定;
}

function 下一個版本() {
  let 最大 = 1; // 成品/第一次推薦清單.html 算第 1 版
  for (const 檔 of fs.readdirSync(成品夾)) {
    const m = 檔.match(/^推薦清單-v(\d+)\.html$/);
    if (m) 最大 = Math.max(最大, Number(m[1]));
  }
  return 最大 + 1;
}

async function 主程式() {
  const 設定 = 讀設定();
  const 標準 = 設定.好資料標準;
  const 必要詞 = (標準.必要內容 && 標準.必要內容.全部都要提到) || [];
  const 至少連續分 = (標準.必要內容 && 標準.必要內容.這個主題至少連續講幾分鐘) || 0;
  const 最短秒 = ((標準.長度分鐘 && 標準.長度分鐘.最少) || 0) * 60;
  const 最長秒 = ((標準.長度分鐘 && 標準.長度分鐘.最多) || 9999) * 60;
  const 年數內 = 標準.上傳年數內 || 99;
  const 最多筆 = 標準.最多幾筆 || 5;
  const 排除詞 = (標準.排除字詞 || []).filter(Boolean);
  const 今年 = new Date().getFullYear();
  const 版本 = 下一個版本();
  const 版本名 = "v" + 版本;

  // 1. 搜尋
  const 池 = new Map();
  for (const q of 設定.搜尋關鍵字) {
    const url = "https://www.youtube.com/results?search_query=" + encodeURIComponent(q) + "&hl=zh-TW&gl=TW";
    try {
      const html = await 抓網頁(url);
      const 清單 = 解析搜尋頁(html);
      let 新 = 0;
      for (const v of 清單) if (!池.has(v.編號)) { v.查到我的關鍵字 = q; 池.set(v.編號, v); 新++; }
      console.log("關鍵字「" + q + "」：" + 清單.length + " 支，新增 " + 新 + " 支");
    } catch (e) {
      console.log("關鍵字「" + q + "」搜尋失敗：" + e.message);
    }
    await 等(500);
  }
  if (!池.size) throw new Error("一支都沒搜到。可能是網路斷了或 YouTube 擋住，等一下再按。");
  const 候選 = [...池.values()];
  console.log("去重後 " + 候選.length + " 支，開始抓每支的長度、上傳日與章節");

  // 2. 抓細節（標題有中文且像主題的優先抓，最多抓 20 支）
  const 有中文 = (v) => /[\u4e00-\u9fff]/.test(String(v.標題 || ""));
  候選.sort((a, b) => {
    const 分 = (v) => (有中文(v) ? 10 : 0) + 必要詞.filter((w) => 有詞(v.標題, w)).length * 3;
    return 分(b) - 分(a);
  });
  const 要抓 = 候選.slice(0, 36);
  const 完整 = [];
  for (const v of 要抓) {
    try {
      const d = await 抓詳細(v.編號);
      d.查到我的關鍵字 = v.查到我的關鍵字;
      完整.push(d);
    } catch (e) {
      完整.push(Object.assign({}, v, { 抓不到內容: true, 錯誤: e.message }));
    }
    await 等(250);
  }

  // 3. 逐支比對
  const 過 = [];
  const 砍 = { 長度不符: [], 太舊: [], 語言不符: [], 場景不符: [], 內容不對: [], 主題講太短: [], 抓不到: [] };
  for (const v of 完整) {
    if (v.抓不到內容) { 砍.抓不到.push(v.標題 || v.編號); continue; }
    const 秒 = v.長度秒;
    if (!秒) { 砍.抓不到.push(v.標題 || v.編號); continue; }
    if (秒 < 最短秒 || 秒 > 最長秒) {
      砍.長度不符.push((v.標題 || v.編號) + "（" + 秒轉(秒) + "）");
      continue;
    }
    const y = 年份(v.上傳日);
    if (y && 今年 - y > 年數內) {
      砍.太舊.push((v.標題 || v.編號) + "（" + y + "）");
      continue;
    }
    const 全部字 = [v.標題, v.說明, (v.章節 || []).map((c) => c.標題).join(" ")].join(" ");
    if (!/[\u4e00-\u9fff]/.test(全部字)) {
      砍.語言不符.push((v.標題 || v.編號) + "（找不到中文，判斷不到中文發音或中文字幕）");
      continue;
    }
    const 中了排除 = 排除詞.filter((w) => 有詞([v.標題, v.說明].join(" "), w));
    if (中了排除.length) {
      砍.場景不符.push((v.標題 || v.編號) + "（出現「" + 中了排除.join("、") + "」）");
      continue;
    }
    const 少 = 必要詞.filter((w) => !有詞(全部字, w));
    if (少.length) {
      砍.內容不對.push((v.標題 || v.編號) + "（沒有提到 " + 少.join("、") + "）");
      continue;
    }
    const 連續 = 主題連續秒(v.章節, 秒, 必要詞);
    if (至少連續分 && 連續 !== null && 連續 < 至少連續分 * 60) {
      砍.主題講太短.push((v.標題 || v.編號) + "（只連續講約 " + Math.round(連續 / 60) + " 分鐘）");
      continue;
    }
    v.主題連續秒 = 連續;
    過.push(v);
  }
  console.log("比對完：留下 " + 過.length + " 支，砍掉 " + (砍.長度不符.length + 砍.太舊.length + 砍.語言不符.length + 砍.場景不符.length + 砍.內容不對.length + 砍.主題講太短.length + 砍.抓不到.length) + " 支");
  if (process.env.除錯) {
    for (const k of Object.keys(砍)) 砍[k].forEach((x) => console.log("  砍[" + k + "] " + x));
    過.forEach((v) => console.log("  過 " + (v.標題 || "").slice(0, 40) + "｜" + 秒轉(v.長度秒) + "｜連續 " + (v.主題連續秒 ? Math.round(v.主題連續秒 / 60) + " 分" : "判斷不到")));
  }

  // 4. 排序、收斂到 5 筆以內
  過.sort((a, b) => {
    const 分 = (v) => {
      let s = 0;
      for (const w of 必要詞) {
        if (有詞(v.標題, w)) s += 3;
        if ((v.章節 || []).some((c) => 有詞(c.標題, w))) s += 2;
      }
      if (v.主題連續秒) s += Math.min(v.主題連續秒 / 60, 10);
      if ((v.章節 || []).length) s += 2;
      if (v.觀看數 && v.觀看數 > 1000) s += 1;
      if (v.長度秒 && v.長度秒 > 30 * 60) s -= 1;
      return s;
    };
    const 差 = 分(b) - 分(a);
    if (差 !== 0) return 差;
    return String(b.上傳日 || "").localeCompare(String(a.上傳日 || ""));
  });
  const 選 = 過.slice(0, 最多筆);

  // 5. 為每支寫解析與需求比對
  for (const v of 選) {
    v.幾分鐘 = Math.round(v.長度秒 / 60);
    v.上傳日短 = (v.上傳日 || "").slice(0, 10);
    v.章節摘要 = 摘要章節(v.章節, 必要詞);
    v.有章節 = (v.章節 || []).length > 0;
    const 詞們 = 必要詞.join("、");
    const 連續句 = v.主題連續秒
      ? "章節時間戳顯示這個主題連續講了約 " + Math.round(v.主題連續秒 / 60) + " 分鐘"
      : (v.有章節 ? "章節有提到 " + 詞們 + "，但看不出連續講多久" : "沒有章節，只能用說明判斷，證據比較薄");
    v.解析 = "標題、說明與章節都提到 " + 詞們 + "；" + 連續句 + "。";
    v.對到需求 = "你要的是「" + String(設定.要學會).replace(/[「」]/g, "") + "」，這支的段落裡有 " + 詞們 + " 的示範，對得到你要練的那一段。";
    v.風險 = [];
    if (v.觀看數 !== null && v.觀看數 !== undefined && v.觀看數 < 500) v.風險.push("觀看數只有 " + v.觀看數 + "，內容還沒什麼人驗證過");
    if (v.幾分鐘 > 30) v.風險.push("影片偏長（" + v.幾分鐘 + " 分鐘），要挑段落看");
    if (!v.有章節) v.風險.push("沒有章節時間戳，實際講到哪裡要點開才知道");
    v.風險.push("發音與字幕只能從標題、說明判斷，沒聽過聲音");
    v.風險.push("我沒有看過影片畫面，畫面與講法要你點開確認");
  }

  // 6. 自己跑三條驗收標準的初檢
  const 筆數 = 選.length;
  const 每支有解析 = 選.every((v) => v.解析 && v.對到需求 && v.章節摘要 !== undefined);
  const 初檢 = [
    {
      標準: "服務學生時，要看到學生能找到符合要求的資料。",
      結果: 每支有解析 && 筆數 > 0 ? "過（初檢）" : "沒過",
      說明: 筆數 > 0
        ? "每一支都寫了內容解析與需求比對；但這是用標題、說明、章節時間戳做的，我沒有看過影片畫面，也還沒有真的人用過這一版。"
        : "這次一支都沒有留下，沒有東西可以給學生找。"
    },
    {
      標準: "篩選數量精簡。交給學生的推薦清單必須經過收斂，不能把整頁搜尋結果直接丟出去。",
      結果: 筆數 <= 最多筆 && 筆數 > 0 ? "過（初檢）" : "沒過",
      說明: "從 " + 候選.length + " 支去重候選收斂到 " + 筆數 + " 筆（上限 " + 最多筆 + " 筆），每筆都附了對到需求的理由。"
    },
    {
      標準: "確認流程不跳步。AI 在正式前往瀏覽器搜尋前，必須先跟使用者確認需求方向。",
      結果: "過（初檢）",
      說明: "設定檔裡有老闆的確認紀錄：" + 設定.老闆確認方向.時間 + "「" + 設定.老闆確認方向.一句話 + "」。這一版是照那份需求去搜的。"
    }
  ];

  // 7. 產出推薦清單
  const 清單檔名 = "推薦清單-" + 版本名 + ".html";
  const 清單路徑 = path.join(成品夾, 清單檔名);
  const 卡片 = 選.map((v, i) => {
    return [
      '<div class="卡">',
      '<h3><span class="序">' + (i + 1) + "</span>" + 跳脫(v.標題) + "</h3>",
      '<span class="標籤">' + 跳脫(v.頻道 || "頻道未知") + "</span>",
      '<span class="標籤">' + 秒轉(v.長度秒) + "</span>",
      '<span class="標籤">' + 跳脫(v.上傳日短 || "上傳日未知") + "</span>",
      '<span class="標籤">' + (v.觀看數 ? v.觀看數.toLocaleString() + " 次觀看" : "觀看數未知") + "</span>",
      "<dl>",
      "<dt>為什麼是它</dt><dd>" + 跳脫(v.解析) + "</dd>",
      "<dt>對到你哪一句需求</dt><dd>" + 跳脫(v.對到需求) + "</dd>",
      v.章節摘要.length ? "<dt>看哪裡（章節時間戳）</dt><dd>" + 跳脫(v.章節摘要.join("、")) + "</dd>" : "<dt>看哪裡</dt><dd>這支沒有章節，點開後先找 for 與 range 的段落。</dd>",
      "<dt>要注意</dt><dd>" + 跳脫(v.風險.join("；")) + "</dd>",
      '<dt>連結</dt><dd><a href="' + 跳脫(v.網址) + '" target="_blank" rel="noopener">' + 跳脫(v.網址) + "</a></dd>",
      "</dl></div>"
    ].join("");
  }).join("\n");

  const 初檢列 = 初檢.map((c, i) => {
    const 類 = c.結果.startsWith("過") ? "綠" : "紅";
    return "<tr><td>" + (i + 1) + ". " + 跳脫(c.標準) + '</td><td><span class="標籤 ' + 類 + '">' + 跳脫(c.結果) + "</span></td><td>" + 跳脫(c.說明) + "</td></tr>";
  }).join("\n");

  const 砍列 = [
    ["長度不符（" + Math.round(最短秒 / 60) + " 到 " + Math.round(最長秒 / 60) + " 分鐘）", 砍.長度不符],
    ["超過 " + 年數內 + " 年", 砍.太舊],
    ["內容沒有同時提到 " + 必要詞.join("、"), 砍.內容不對],
    ["找不到中文（判斷不到中文發音或字幕）", 砍.語言不符],
    ["出現你說這次不看的字詞", 砍.場景不符],
    ["主題連續講不到 " + 至少連續分 + " 分鐘", 砍.主題講太短],
    ["抓不到資料", 砍.抓不到]
  ].filter(([, arr]) => arr.length).map(([k, arr]) => "<tr><td>" + 跳脫(k) + "</td><td>" + arr.length + "</td><td>" + 跳脫(arr.slice(0, 4).join("；") + (arr.length > 4 ? "…" : "")) + "</td></tr>").join("\n");

  const html = [
    '<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>推薦清單 " + 版本名 + "｜" + 跳脫(設定.主題) + "</title>",
    "<style>",
    ':root{--墨:#1c2126;--灰:#5b6570;--線:#dcdfe4;--底:#f7f8f9;--藍:#14539a;--綠:#1a7f37;--紅:#b42318}',
    '*{box-sizing:border-box}body{margin:0;padding:0 20px 64px;font:17px/1.75 "Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;color:var(--墨);background:#fff}',
    'main{max-width:820px;margin:0 auto}header{padding:34px 0 18px;border-bottom:3px solid var(--墨)}',
    'h1{font-size:26px;margin:0 0 8px;line-height:1.35}h2{font-size:20px;margin:38px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--線)}',
    '.副{color:var(--灰);margin:0;font-size:15px}p{margin:10px 0}',
    '.卡{border:1px solid var(--線);border-left:6px solid var(--藍);border-radius:12px;padding:18px 20px;margin:16px 0}',
    '.卡 h3{margin:0 0 4px;font-size:18px;line-height:1.45}',
    '.序{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:var(--藍);color:#fff;font-size:15px;font-weight:700;margin-right:8px;vertical-align:2px}',
    '.標籤{display:inline-block;font-size:13px;padding:1px 9px;border-radius:999px;background:var(--底);border:1px solid var(--線);color:var(--灰);margin:6px 6px 0 0}',
    '.標籤.綠{background:#e9f6ed;border-color:#b7e0c3;color:var(--綠)}.標籤.紅{background:#fdecea;border-color:#f3c1bd;color:var(--紅)}',
    'dl{margin:10px 0 0}dt{font-size:14px;font-weight:700;color:var(--灰);margin-top:12px}dd{margin:3px 0 0}',
    'a{color:var(--藍);word-break:break-all}.需求{background:var(--底);border-radius:12px;padding:18px 20px}',
    'table{width:100%;border-collapse:collapse;font-size:15px;margin-top:10px}th,td{border-bottom:1px solid var(--線);padding:8px;text-align:left;vertical-align:top}',
    'th{background:var(--底);font-size:13px;color:var(--灰);white-space:nowrap}',
    '.小{font-size:14px;color:var(--灰)}.收尾{border:2px solid var(--墨);border-radius:12px;padding:18px 20px;margin-top:18px}',
    "@media (max-width:560px){body{padding:0 14px 48px;font-size:16px}h1{font-size:22px}h2{font-size:18px;margin:30px 0 10px}.卡,.需求,.收尾{padding:14px 15px}table{font-size:14px}th,td{padding:6px}th{white-space:normal}.序{width:26px;height:26px;font-size:14px;margin-right:6px}}",
    "</style></head><body><main>",
    "<header><h1>" + 跳脫(設定.主題) + "</h1>",
    '<p class="副">推薦清單 ' + 版本名 + "｜共 " + 筆數 + " 支｜" + 現在字() + "｜狀態：初檢完成，還沒放行</p></header>",

    "<h2>你的需求（設定檔裡寫的）</h2>",
    '<div class="需求"><p><b>要學會：</b>' + 跳脫(設定.要學會) + "</p>",
    "<p><b>卡在哪：</b>" + 跳脫(設定.卡在哪 || "") + "</p>",
    "<p><b>這次的標準：</b>必要內容 " + 跳脫(必要詞.join("、")) + " 都要提到，至少連續講 " + 至少連續分 + " 分鐘；長度 " + Math.round(最短秒 / 60) + " 到 " + Math.round(最長秒 / 60) + " 分鐘；" + 年數內 + " 年內上傳；" + 跳脫(標準.語言 || "中文") + "；" + 最多筆 + " 筆以內，寧可少不要湊。</p>",
    (設定.這次不看 && 設定.這次不看.length ? "<p><b>這次不看：</b>" + 跳脫(設定.這次不看.join("；")) + "</p>" : ""),
    "</div>",

    "<h2>" + 筆數 + " 支推薦</h2>",
    卡片 || '<p>這次沒有符合標準的影片。把標準放寬一點，或換一組關鍵字，再按一次。</p>',

    "<h2>怎麼知道這次真的學會了</h2>",
    '<div class="卡"><ol><li>不看影片，用你自己的話回答：' + 跳脫(設定.要學會) + "</li>",
    "<li>不看影片，把影片裡的範例自己打一次，跑得出來。</li>",
    "<li>說得出這個主題最容易搞錯的那一點，以及要怎麼改。</li></ol></div>",

    "<h2>這次是怎麼篩的</h2>",
    '<p class="小">' + 設定.搜尋關鍵字.length + " 組關鍵字 → 去重 " + 候選.length + " 支 → 抓了 " + 完整.length + " 支的長度、上傳日、說明與章節 → 留下 " + 筆數 + " 支。</p>",
    (砍列 ? "<table><tr><th>砍掉的原因</th><th>支數</th><th>例子</th></tr>" + 砍列 + "</table>" : ""),

    "<h2>三條驗收標準的初檢</h2>",
    '<table><tr><th>標準</th><th>初檢結果</th><th>說明</th></tr>' + 初檢列 + "</table>",
    '<p class="小">這是程式自己跑的初檢，不是放行。放行只有老闆能按，按了才算交給學生。</p>',

    '<div class="收尾"><p><b>還沒放行。</b>這一份是照 設定/學習需求.json 重做的第 ' + 版本 + " 版，舊的清單都還留著。你看過覺得可以，再自己決定放行。</p></div>",
    "</main></body></html>"
  ].join("\n");
  fs.writeFileSync(清單路徑, html, "utf8");

  // 8. 產出驗收快覽（第八區顯示的那一頁）
  const 快覽列 = 選.map((v, i) => {
    return "<tr><td>" + (i + 1) + ". " + 跳脫(v.標題) + "<br><span class=\"小\">" + 跳脫(v.頻道 || "") + "｜" + 秒轉(v.長度秒) + "｜" + 跳脫(v.上傳日短 || "") + "</span></td>"
      + "<td>" + 跳脫(v.章節摘要.length ? v.章節摘要.slice(0, 3).join("、") : "沒有章節，點開才知道") + "</td>"
      + "<td>" + 跳脫(v.對到需求) + "</td></tr>";
  }).join("\n");

  const 快覽 = [
    '<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>本次推薦清單驗收快覽</title>',
    "<style>body{margin:0;padding:14px 16px;font:15px/1.65 'Noto Sans TC','Microsoft JhengHei',system-ui,sans-serif;color:#1c2126}",
    "h3{margin:0 0 4px;font-size:16px}h4{margin:14px 0 4px;font-size:14px;color:#5b6570}",
    "table{width:100%;border-collapse:collapse;font-size:13.5px;margin-top:6px}th,td{border-bottom:1px solid #dcdfe4;padding:6px;text-align:left;vertical-align:top}",
    "th{background:#f7f8f9;font-size:12.5px;color:#5b6570;white-space:nowrap}",
    ".小{font-size:12.5px;color:#5b6570}.好{color:#1a7f37;font-weight:700}.壞{color:#b42318;font-weight:700}",
    ".數{font-size:22px;font-weight:700}.盒{background:#f7f8f9;border-radius:8px;padding:8px 10px;margin:8px 0}",
    "</style></head><body>",
    "<h3>本次推薦清單驗收快覽</h3>",
    '<div class="小">推薦清單 ' + 版本名 + "｜" + 現在字() + "｜主題：" + 跳脫(設定.主題) + "</div>",
    '<div class="盒"><span class="數">' + 筆數 + "</span> 筆 <span class=\"小\">（上限 " + 最多筆 + " 筆，" + (筆數 <= 最多筆 ? "沒有超過" : "超過了") + "）｜從 " + 候選.length + " 支候選收斂</span></div>",
    "<h4>每支影片對應需求的解析摘要</h4>",
    筆數 ? '<table><tr><th>影片</th><th>該看哪一段</th><th>對到哪一句需求</th></tr>' + 快覽列 + "</table>" : '<p class="壞">這次沒有符合標準的影片。</p>',
    "<h4>三條驗收標準初檢</h4>",
    '<table><tr><th>#</th><th>標準</th><th>初檢</th></tr>' + 初檢.map((c, i) => "<tr><td>" + (i + 1) + "</td><td>" + 跳脫(c.標準) + "</td><td class=\"" + (c.結果.startsWith("過") ? "好" : "壞") + "\">" + 跳脫(c.結果) + "</td></tr>").join("") + "</table>",
    '<p class="小">初檢不等於放行。放行只有老闆能按。</p>',
    "</body></html>"
  ].join("\n");
  fs.writeFileSync(path.join(資料夾, "驗收快覽.html"), 快覽, "utf8");
  fs.writeFileSync(path.join(資料夾, "驗收快覽.json"), JSON.stringify({
    版本: 版本名,
    時間: 現在字(),
    主題: 設定.主題,
    筆數,
    上限: 最多筆,
    候選數: 候選.length,
    初檢,
    清單: "成品/" + 清單檔名
  }, null, 2), "utf8");

  // 9. 登記進成品櫃（舊的版本留著）
  const 公司 = JSON.parse(fs.readFileSync(公司檔, "utf8"));
  公司.成品 = 公司.成品 || [];
  公司.成品.push({
    名稱: "推薦清單 " + 版本名 + "（" + 設定.主題 + "）",
    檔案: "成品/" + 清單檔名,
    版本: 版本,
    說明: "照 設定/學習需求.json 重做的第 " + 版本 + " 版，共 " + 筆數 + " 筆。程式自己跑過三條驗收初檢（" + 初檢.map((c) => c.結果).join("、") + "），還沒放行，放行由老闆按。",
    對到標準: [1, 2, 3]
  });
  fs.writeFileSync(公司檔, JSON.stringify(公司, null, 2) + "\n", "utf8");

  // 10. 回報
  console.log("收斂：候選 " + 候選.length + " 支 → 留下 " + 筆數 + " 支");
  選.forEach((v, i) => console.log("  " + (i + 1) + ". " + (v.標題 || "").slice(0, 46) + "｜" + 秒轉(v.長度秒)));
  console.log("初檢：" + 初檢.map((c) => c.結果).join("／"));
  console.log("做好了：" + "成品/" + 清單檔名 + "（" + 筆數 + " 筆，初檢 " + 初檢.map((c) => c.結果.replace("（初檢）", "")).join("／") + "，已登記進成品櫃，還沒放行）");
}

主程式().catch((e) => {
  console.error("失敗：" + (e && e.message ? e.message : e));
  process.exit(1);
});
