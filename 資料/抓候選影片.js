// 抓 YouTube 影片的基本資料（標題、頻道、長度、上傳日、說明、章節）
// 用法：node 資料/抓候選影片.js
const fs = require('fs');
const path = require('path');

const ids = [
  'EQB36AjSCDk',
  '1_1LeK-MGEE',
  'PEtkXmHiKVc',
  'yDW-qwYSJlo',
  'hF7_UirKnvo',
  'WENwbEcBLM8',
  'c5Hf9vvK8kY',
  'BXISL7P2ST0',
  'Ipr85j-Ck40',
  '4KkK-8CrEz4',
  'wCfiGqPiAF8',
  'KhnuW1EcwtQ',
  'eYHdsGB7lmw'
];

function unesc(s) {
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

(async () => {
  const out = [];
  for (const id of ids) {
    try {
      const res = await fetch('https://www.youtube.com/watch?v=' + id, {
        headers: {
          'accept-language': 'zh-TW,zh;q=0.9,en;q=0.8',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        }
      });
      const html = await res.text();
      const pick = (re) => { const m = html.match(re); return m ? m[1] : null; };
      const title = pick(/"title":"((?:[^"\\]|\\.)*)","lengthSeconds"/) || pick(/<meta name="title" content="([^"]*)"/);
      const len = pick(/"lengthSeconds":"(\d+)"/);
      const up = pick(/"uploadDate":"([^"]+)"/);
      const views = pick(/"viewCount":"(\d+)"/);
      const author = pick(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/);
      let desc = pick(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
      desc = desc ? unesc(desc) : null;
      const chapters = [];
      const cr = /"chapterRenderer":\{"title":\{"simpleText":"((?:[^"\\]|\\.)*)"\},"timeRangeStartMillis":(\d+)/g;
      let cm;
      while ((cm = cr.exec(html)) !== null) {
        chapters.push({ 標題: unesc(cm[1]), 起秒: Math.round(Number(cm[2]) / 1000) });
      }
      out.push({
        編號: id,
        網址: 'https://www.youtube.com/watch?v=' + id,
        標題: title ? unesc(title) : null,
        頻道: author ? unesc(author) : null,
        長度秒: len ? Number(len) : null,
        上傳日: up,
        觀看數: views ? Number(views) : null,
        章節: chapters,
        說明: desc
      });
      console.log('抓到', id, title ? unesc(title).slice(0, 40) : '（沒有標題）', len ? Math.round(len / 60) + ' 分鐘' : '長度未知');
    } catch (e) {
      out.push({ 編號: id, 網址: 'https://www.youtube.com/watch?v=' + id, 錯誤: e.message });
      console.log('失敗', id, e.message);
    }
  }
  const file = path.join(__dirname, '候選影片-原始資料2.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 2), 'utf8');
  console.log('做好了：' + file + '（' + out.length + ' 支）');
})();
