const ids = ['PEtkXmHiKVc', 'EQB36AjSCDk', 'hF7_UirKnvo', 'QEjfneKMM7E'];
const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
(async () => {
  for (const id of ids) {
    try {
      const r = await fetch('https://www.youtube.com/watch?v=' + id + '&hl=zh-TW', { headers: { 'accept-language': 'zh-TW,zh;q=0.9', 'user-agent': ua } });
      const t = await r.text();
      const len = (t.match(/"lengthSeconds":"(\d+)"/) || [])[1];
      const chap = (t.match(/"chapterRenderer"/g) || []).length;
      const dep = (t.match(/"playabilityStatus":\{"status":"([A-Z_]+)"/) || [])[1];
      const ttl = (t.match(/"title":"((?:[^"\\]|\\.)*)","lengthSeconds"/) || [])[1];
      console.log(id, 'HTTP', r.status, 'len', len, 'chapters', chap, 'status', dep, 'title', ttl ? ttl.slice(0, 30) : null, 'size', t.length);
    } catch (e) { console.log(id, 'ERR', e.message); }
    await new Promise(r => setTimeout(r, 400));
  }
})();
