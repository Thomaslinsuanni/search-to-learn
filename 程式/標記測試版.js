// 把指定版本的成品標成「測試版・不採用」，留在成品櫃裡不刪檔。
// 用法：node 程式/標記測試版.js 2 3 4
const fs = require("fs");
const path = require("path");
const 檔 = path.join(__dirname, "..", "公司", "公司資料.json");
const 版本們 = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
if (!版本們.length) { console.log("要給版本號，例如：node 程式/標記測試版.js 2 3"); process.exit(1); }
const 公司 = JSON.parse(fs.readFileSync(檔, "utf8"));
let 改 = 0;
for (const p of 公司.成品 || []) {
  if (版本們.includes(Number(p.版本)) && String(p.名稱).startsWith("推薦清單 v")) {
    if (!String(p.名稱).includes("測試版")) p.名稱 = "推薦清單 v" + p.版本 + "（測試版・不採用）";
    p.說明 = "這是程式開發時我自己試跑的版本，不採用，只留著對照。真正的清單以最新一版為準。";
    改++;
  }
}
fs.writeFileSync(檔, JSON.stringify(公司, null, 2) + "\n", "utf8");
console.log("標好了 " + 改 + " 筆：" + 版本們.join("、"));
