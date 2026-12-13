// I4582 W7 駕駛艙中控台（OpenCode 2.x 外掛版本）
//
// 2026-12-13：老闆這台電腦的 OpenCode 更新到 2.2.6，外掛的寫法換了（舊版匯出的函式新版看不懂，
// 日誌寫「Plugin must export a default definition with an id and an effect or setup function」）。
// 這支改成新版格式：export default { id, setup(ctx) }，其餘功能與舊版相同。
// 舊版留在 資料/垃圾桶/主控台外掛-舊版-20261213.js，要對照可以看那一支。
//
// 安全：只聽 127.0.0.1；只接受固定幾種動作，不接受任意指令；每次開專案產生一把隨機鑰匙，
// 只放在外掛自己送出去的中控台網頁裡。成品櫃只送 成品/ 底下的檔，路徑裡有 .. 一律拒絕。
// 第八區「我的公司加的」讀 公司/中控台加的.json，按鍵只跑那份檔裡寫好的指令。
import { createServer } from "node:http"
import { spawn } from "node:child_process"
import { readFile, writeFile, mkdir, stat } from "node:fs/promises"
import { join, normalize, extname, sep } from "node:path"
import { randomBytes } from "node:crypto"

const 起始埠 = 4777

const 前言 = {
  討論: 話 => "【中控台・老闆按「跟它討論」：這一則只想、只回話，不動任何檔，不跑任何指令】\n" + 話,
  照做: 話 => "【中控台・老闆按「照這樣做」：照 AGENTS.md 開工，每一步都更新 公司/公司資料.json 的目前階段與流程狀態】\n" + 話,
  回答: 話 => "【中控台・老闆在「AI 在等你的事」回答了】\n" + 話 + "\n把這個決定寫進 公司/公司資料.json 那一題的「老闆的決定」。你原本在做成品，就接著做；原本是開好公司、在等老闆看策略與流程，就停在那裡，等他按「照這樣做」。",
}

const 型別 = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".srt": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4",
  ".pdf": "application/pdf",
}

export default {
  id: "course.driving-console",
  async setup(ctx) {
    const directory = ctx.location?.directory || process.cwd()
    const 鑰匙 = randomBytes(16).toString("hex")
    const 記 = (level, message) => {
      const 行 = `[中控台] ${level} ${message}`
      if (level === "error" || level === "warn") console.error(行)
      else console.log(行)
    }
    const 讀身體 = req => new Promise((ok, no) => {
      let b = ""
      req.on("data", c => { b += c; if (b.length > 20000) no(new Error("太長")) })
      req.on("end", () => ok(b))
    })
    const 回 = (res, code, type, body) => { res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(body) }
    const 回JSON = (res, 物) => 回(res, 200, "application/json; charset=utf-8", JSON.stringify(物))
    const 取 = r => r?.data ?? r

    // AI 代表固定用同一段對話，老闆在中控台講的話一直接著談。對話編號存在 公司/代表對話.txt
    const 代表檔 = join(directory, "公司", "代表對話.txt")
    let 代表 = ""
    const 找代表 = async (要建) => {
      if (!代表) { try { 代表 = (await readFile(代表檔, "utf8")).trim() } catch {} }
      if (代表) {
        try { const s = 取(await ctx.session.get({ sessionID: 代表 })); if (s?.id || s?.sessionID) return 代表 } catch {}
        代表 = ""
      }
      if (!要建) return ""
      const s = 取(await ctx.session.create({ title: "中控台：AI 代表" }))
      代表 = s.id || s.sessionID
      await mkdir(join(directory, "公司"), { recursive: true })
      await writeFile(代表檔, 代表 + "\n")
      return 代表
    }

    const 讀資料 = async () => {
      let 資料 = "{}"
      try {
        資料 = await readFile(join(directory, "公司", "公司資料.json"), "utf8")
        try { JSON.parse(資料) }
        catch {
          // 公司寫檔時常在字串裡留下看不見的 Tab、換行（2026-10-11 電腦版實跑撞到）。換成空白再讀；多出來的反斜線拿掉
          const 修 = 資料.replace(/[\u0000-\u001f]/g, " ").replace(/\\(?!["\\/bfnrtu])/g, "")
          JSON.parse(修); 資料 = 修
        }
      }
      catch (e) { 資料 = JSON.stringify({ 還沒有: String(e).includes("ENOENT") ? "公司還沒蓋" : "公司資料.json 讀不了：公司可能正在寫，等一分鐘；一直這樣的話，在對話區跟 AI 代表說「公司資料.json 讀不了，請修好格式」" }) }
      return 資料
    }

    // 「八、我的公司加的」那幾個鍵的最近一次結果；上次開著時的紀錄從 公司/按鍵紀錄.json 讀回來
    let 跑的紀錄 = {}
    try { 跑的紀錄 = JSON.parse(await readFile(join(directory, "公司", "按鍵紀錄.json"), "utf8")); for (const k in 跑的紀錄) 跑的紀錄[k].正在跑 = false } catch {}

    // 2.x 的對話訊息形狀可能有些欄位不同，這裡兩種都認
    const 拆訊息 = m => {
      const info = m.info || m
      const parts = Array.isArray(m.parts) ? m.parts
        : Array.isArray(m.content) ? m.content
        : []
      const 字 = parts.filter(p => p && p.type === "text" && !p.synthetic).map(p => typeof p.text === "string" ? p.text : "").join("\n").trim()
      const 工具 = parts.filter(p => p && p.type === "tool").map(p => (p.tool || p.name || "工具") + (p.state?.status === "running" ? "（進行中）" : ""))
      return { info, 字, 工具 }
    }
    const 模型解 = 字 => {
      if (!字 || !/^[\w.-]+\/[\w.:-]+$/.test(字)) return null
      const [providerID, ...rest] = 字.split("/")
      return { providerID, id: rest.join("/") }
    }
    const 送話 = async (id, 模式, 話, 模型) => {
      const m = 模型解(模型)
      if (m) { try { await ctx.session.switchModel({ sessionID: id, model: m }) } catch (e) { 記("warn", "換模型沒成：" + e) } }
      return ctx.session.prompt({ sessionID: id, text: 前言[模式](String(話).slice(0, 4000)) })
    }

    const 伺服器 = createServer(async (req, res) => {
      try {
        const u = new URL(req.url, "http://127.0.0.1")
        const 路 = decodeURIComponent(u.pathname)   // 瀏覽器會把中文網址轉成 %E8… 的編碼
        if (req.method === "GET" && 路 === "/") {
          const 頁 = (await readFile(join(directory, "主控台.html"), "utf8")).replace("__鑰匙__", 鑰匙)
          return 回(res, 200, "text/html; charset=utf-8", 頁)
        }
        if (req.method === "GET" && 路 === "/資料") return 回(res, 200, "application/json; charset=utf-8", await 讀資料())

        if (req.method === "GET" && 路 === "/對話") {
          const id = await 找代表(false)
          if (!id) return 回JSON(res, { 還沒開始: true, 訊息: [], 忙: false, 待辦: [], 幫手: [] })
          const 訊息們 = 取(await ctx.session.context({ sessionID: id })) || []
          const 訊息 = 訊息們.slice(-40).map(m => {
            const { info, 字, 工具 } = 拆訊息(m)
            return { 誰: info && info.role === "user" ? "老闆" : "AI 代表", 字, 工具, 時間: info?.time?.created || 0 }
          }).filter(m => m.字 || m.工具.length)
          // 忙不忙：看最後一則訊息。老闆剛說完話、或 AI 那則還沒完成，就是還在忙
          const 末 = [...訊息們].reverse().find(m => (m.info || m).role)
          const 末資訊 = 末 ? (末.info || 末) : null
          const 忙 = !!末資訊 && (末資訊.role === "user" || !末資訊.time?.completed)
          const 錯 = 末資訊 && 末資訊.error
          const 錯誤 = 錯 && !忙 ? String(錯.data?.message || 錯.name || "出錯了") : ""
          const 模型 = 末資訊 ? [末資訊.providerID, 末資訊.modelID].filter(Boolean).join("/") : ""
          // 最後一次動靜：最後幾則訊息與其中每一段的時間取最晚的
          let 動靜 = 0
          for (const m of 訊息們.slice(-3)) {
            const info = m.info || m
            const t = info.time || {}; 動靜 = Math.max(動靜, t.created || 0, t.completed || 0)
            const parts = Array.isArray(m.parts) ? m.parts : Array.isArray(m.content) ? m.content : []
            for (const p of parts) { const pt = p.time || p.state?.time || {}; 動靜 = Math.max(動靜, pt.start || 0, pt.end || 0) }
          }
          const 卡住 = 忙 && 動靜 > 0 && Date.now() - 動靜 > 3 * 60 * 1000
          let 待辦 = [], 幫手 = []
          if (typeof ctx.session.todo === "function") {
            try { 待辦 = (取(await ctx.session.todo({ sessionID: id })) || []).map(t => ({ 內容: t.content, 狀態: t.status })) } catch {}
          }
          if (typeof ctx.session.children === "function") {
            try { 幫手 = (取(await ctx.session.children({ sessionID: id })) || []).map(k => ({ 名字: k.title, 在做: false })) } catch {}
          }
          return 回JSON(res, { 訊息, 忙, 待辦, 幫手, 錯誤, 模型, 卡住, 幾分鐘沒動: 動靜 ? Math.round((Date.now() - 動靜) / 60000) : 0 })
        }

        if (req.method === "POST" && (路 === "/說" || 路 === "/停" || 路 === "/重來")) {
          if (req.headers["x-key"] !== 鑰匙) return 回(res, 403, "text/plain; charset=utf-8", "鑰匙不對")
          if (路 === "/重來") {
            // 卡住時：停掉舊的那一段，開一段新的 AI 代表對話，請它讀公司資料接著做
            const { 模型 } = JSON.parse((await 讀身體(req)) || "{}")
            const 舊 = await 找代表(false)
            if (舊) { try { await ctx.session.interrupt({ sessionID: 舊, resume: false }) } catch {} }
            代表 = ""; try { await writeFile(代表檔, "") } catch {}
            const id = await 找代表(true)
            const 話 = "【中控台・老闆按「卡住了，換一段新對話接著做」】\n上一段對話卡住了，這是新的一段。先讀 AGENTS.md、公司/記住的事.md、公司/公司資料.json，看流程做到哪、成品/ 裡已經有哪些檔（有做好卻還沒登記進 成品 的，先登記），然後從還沒完成的那一步接著做。先用一兩句告訴老闆你看到做到哪、接下來做什麼。"
            ;(async () => { try { await 送話(id, "照做", 話, 模型) } catch (e) { 記("error", "重來失敗：" + e) } })()
            return 回JSON(res, { ok: true })
          }
          if (路 === "/停") {
            const id = await 找代表(false)
            if (id) { try { await ctx.session.interrupt({ sessionID: id, resume: false }) } catch (e) { 記("warn", "停下來失敗：" + e) } }
            return 回JSON(res, { ok: true })
          }
          const { 模式, 話, 模型 } = JSON.parse(await 讀身體(req))
          if (!前言[模式]) return 回(res, 400, "text/plain; charset=utf-8", "沒有這個動作")
          if (!String(話 || "").trim()) return 回(res, 400, "text/plain; charset=utf-8", "沒有寫字")
          const id = await 找代表(true)
          ;(async () => { try { await 送話(id, 模式, 話, 模型) } catch (e) { 記("error", "送給 AI 代表失敗：" + e) } })()
          return 回JSON(res, { ok: true })
        }

        if (req.method === "GET" && 路 === "/加的") {
          let 加 = {}
          try { 加 = JSON.parse(await readFile(join(directory, "公司", "中控台加的.json"), "utf8")) }
          catch (e) { 加 = String(e).includes("ENOENT") ? {} : { 讀不了: "公司/中控台加的.json 格式壞了：" + String(e.message || e).slice(0, 200) } }
          return 回JSON(res, { ...加, 跑的紀錄: 跑的紀錄 })
        }

        if (req.method === "POST" && 路 === "/按") {
          if (req.headers["x-key"] !== 鑰匙) return 回(res, 403, "text/plain; charset=utf-8", "鑰匙不對")
          const { 名稱 } = JSON.parse((await 讀身體(req)) || "{}")
          let 加 = {}
          try { 加 = JSON.parse(await readFile(join(directory, "公司", "中控台加的.json"), "utf8")) } catch (e) { return 回(res, 400, "text/plain; charset=utf-8", "公司/中控台加的.json 讀不了：" + e.message) }
          const 鍵 = (加.按鍵 || []).find(k => k.名稱 === 名稱)
          if (!鍵 || !String(鍵.指令 || "").trim()) return 回(res, 400, "text/plain; charset=utf-8", "公司/中控台加的.json 裡沒有這個鍵，或它沒寫指令")
          if (跑的紀錄[名稱]?.正在跑) return 回(res, 409, "text/plain; charset=utf-8", "這個鍵還在跑")
          const 紀 = 跑的紀錄[名稱] = { 正在跑: true, 開始: Date.now(), 輸出: "" }
          const 子 = spawn(String(鍵.指令), { cwd: directory, shell: true, windowsHide: true })
          const 收 = b => { 紀.輸出 = (紀.輸出 + b.toString()).slice(-6000) }
          子.stdout.on("data", 收); 子.stderr.on("data", 收)
          const 限 = setTimeout(() => { 收("\n（跑超過 15 分鐘，中控台把它停掉了）"); 子.kill() }, 15 * 60 * 1000)
          const 收尾 = async (碼, 錯) => {
            clearTimeout(限); if (!紀.正在跑) return
            if (錯) 收("\n" + 錯)
            紀.正在跑 = false; 紀.結束 = Date.now(); 紀.成功 = 碼 === 0
            try { await writeFile(join(directory, "公司", "按鍵紀錄.json"), JSON.stringify(跑的紀錄, null, 2)) } catch {}
          }
          子.on("close", 碼 => 收尾(碼)); 子.on("error", e => 收尾(1, "跑不起來：" + e.message))
          return 回JSON(res, { ok: true })
        }

        if (req.method === "GET" && 路.startsWith("/看/")) {
          const 相對 = 路.slice("/看/".length)
          const 段 = 相對.split(/[\\/]/)
          if (段.includes("..") || 段.some(x => x.startsWith("."))) return 回(res, 403, "text/plain; charset=utf-8", "不行")
          const 檔 = normalize(join(directory, 相對))
          if (!檔.startsWith(normalize(directory) + sep)) return 回(res, 403, "text/plain; charset=utf-8", "不行")
          try {
            const s = await stat(檔)
            if (!s.isFile()) return 回(res, 404, "text/plain; charset=utf-8", "不是檔案")
            res.writeHead(200, { "Content-Type": 型別[extname(檔).toLowerCase()] || "text/plain; charset=utf-8", "Cache-Control": "no-store", "Content-Length": s.size })
            return res.end(await readFile(檔))
          } catch { return 回(res, 404, "text/plain; charset=utf-8", "資料夾裡沒有這個檔：" + 相對) }
        }

        if (req.method === "GET" && 路.startsWith("/成品/")) {
          const 相對 = 路.slice("/成品/".length)
          if (相對.split(/[\\/]/).includes("..")) return 回(res, 403, "text/plain; charset=utf-8", "不行")
          const 根 = join(directory, "成品")
          const 檔 = normalize(join(根, 相對))
          if (!檔.startsWith(根 + sep)) return 回(res, 403, "text/plain; charset=utf-8", "不行")
          try {
            const s = await stat(檔)
            if (!s.isFile()) return 回(res, 404, "text/plain; charset=utf-8", "不是檔案")
            const 型 = 型別[extname(檔).toLowerCase()] || "application/octet-stream"
            res.writeHead(200, { "Content-Type": 型, "Cache-Control": "no-store", "Content-Length": s.size })
            return res.end(await readFile(檔))
          } catch { return 回(res, 404, "text/plain; charset=utf-8", "成品櫃裡沒有這個檔：" + 相對) }
        }
        回(res, 404, "text/plain; charset=utf-8", "沒有這一頁")
      } catch (e) {
        回(res, 500, "text/plain; charset=utf-8", "中控台出錯：" + e)
      }
    })

    // 4777 被占了（例如另一個工作資料夾也開著），就往下找空的，最多試到 4796。實際網址寫進 公司/主控台網址.txt
    let 埠 = 起始埠
    const 開 = () => 伺服器.listen(埠, "127.0.0.1")
    伺服器.on("error", e => {
      if (e.code === "EADDRINUSE" && 埠 < 起始埠 + 19) { 埠 += 1; return 開() }
      記("warn", "中控台沒開成：" + e)
    })
    伺服器.on("listening", async () => {
      const 網址 = "http://127.0.0.1:" + 埠
      記("info", "中控台開在 " + 網址)
      try { await mkdir(join(directory, "公司"), { recursive: true }); await writeFile(join(directory, "公司", "主控台網址.txt"), 網址 + "\n") } catch {}
    })
    開()

    return () => { try { 伺服器.close() } catch {} }
  },
}
