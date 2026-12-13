// 直接抓 YouTube 搜尋結果頁，列出候選影片（標題、長度、上傳時間、頻道、編號）
// 用法：node 資料/搜尋youtube.js
const fs = require('fs');
const path = require('path');

const 查詢 = [
  'python for 迴圈 range 教學',
  'python 迴圈 教學 range 新手',
  'python for loop range 中文教學',
  'python 入門 迴圈 for range 範例'
];

function 解碼(s) {
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, ' ');
}

function 解析(html) {
  const 結果 = [];
  const 切 = html.split('"videoRenderer":{');
  切.shift();
  for (const 塊 of 切) {
    const id = (塊.match(/^"videoId":"([\w-]{11})"/) || [])[1];
    if (!id) continue;
    const 標題m = 塊.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    const 長度m = 塊.match(/"lengthText":\{[^}]*?"simpleText":"([\d:]+)"/);
    const 時間m = 塊.match(/"publishedTimeText":\{"simpleText":"([^"]+)"/);
    const 頻道m = 塊.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    const 觀看m = 塊.match(/"viewCountText":\{"simpleText":"([^"]+)"/);
    if (!標題m) continue;
    結果.push({
      編號: id,
      標題: 解碼(標題m[1]),
      長度: 長度m ? 長度m[1] : null,
      上傳: 時間m ? 解碼(時間m[1]) : null,
      頻道: 頻道m ? 解碼(頻道m[1]) : null,
      觀看: 觀看m ? 解碼(觀看m[1]) : null
    });
  }
  return 結果;
}

(async () => {
  const 全部 = new Map();
  for (const q of 查詢) {
    const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&hl=zh-TW&gl=TW';
    const res = await fetch(url, {
      headers: {
        'accept-language': 'zh-TW,zh;q=0.9,en;q=0.8',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      }
    });
    const html = await res.text();
    const 清單 = 解析(html);
    console.log('查詢「' + q + '」抓到 ' + 清單.length + ' 支');
    for (const v of 清單) if (!全部.has(v.編號)) { v.查到我的查詢 = q; 全部.set(v.編號, v); }
  }
  const 清單 = [...全部.values()];
  const 檔 = path.join(__dirname, '搜尋結果-原始.json');
  fs.writeFileSync(檔, JSON.stringify(清單, null, 2), 'utf8');
  console.log('做好了：' + 檔 + '（共 ' + 清單.length + ' 支不重複）');
  for (const v of 清單) console.log(v.編號, '|', v.長度, '|', v.上傳, '|', v.頻道, '|', v.標題);
})();
