import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { launchBrowser, launchPersistent, newPage } from "./lib/browser.mjs";
import { buildSearchUrl, buildShopUrl, collectShop, localeFor } from "./lib/shopee.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { lookupAll } from "./lib/lookup.mjs";
import { SOURCES } from "./lib/sources.mjs";
import { loadToken } from "./lib/token.mjs";

const PORT = Number(process.env.AGENT_PORT ?? 4777);
const HOST = "127.0.0.1"; // 이 PC 안에서만 접속 가능
const MAX_QUERIES = 30;
const token = loadToken();

const safeEq = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

let browser = null;
let busy = false;
async function getBrowser() {
  if (browser && browser.isConnected()) return browser;
  browser = await launchBrowser();
  return browser;
}

function cors(req, res) {
  // 웹 화면(다른 주소)에서 이 PC의 도우미를 부를 수 있게 허용한다. 접속은 토큰으로만 통과된다.
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, x-agent-token");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
}
const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let n = 0;
    const chunks = [];
    req.on("data", (c) => { n += c.length; if (n > 100_000) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const server = createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const given = String(req.headers["x-agent-token"] ?? "");
  if (!safeEq(given, token)) return send(res, 401, { error: "접속 토큰이 올바르지 않습니다. 도우미 창에 표시된 토큰을 설정 화면에 붙여 넣으세요." });

  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, version: "0.1.0", sources: Object.keys(SOURCES), busy });

  if (req.method === "POST" && req.url === "/lowest-price") {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: "요청 형식이 올바르지 않습니다." }); }
    const queries = Array.isArray(body.queries) ? body.queries.filter((q) => typeof q === "string").map((q) => q.trim()).filter(Boolean) : [];
    if (!queries.length) return send(res, 400, { error: "queries가 비어 있습니다." });
    if (queries.length > MAX_QUERIES) return send(res, 413, { error: `한 번에 ${MAX_QUERIES}개까지 조회할 수 있습니다.` });
    const sources = Array.isArray(body.sources) && body.sources.length ? body.sources.filter((s) => SOURCES[s]) : Object.keys(SOURCES);
    if (busy) return send(res, 429, { error: "이미 조회 중입니다. 끝난 뒤 다시 시도하세요." });
    busy = true;
    let closePage = null;
    try {
      const b = await getBrowser();
      const { page, close } = await newPage(b);
      closePage = close;
      console.log(`[조회] ${queries.length}개 검색어 · ${sources.join(", ")}`);
      const results = await lookupAll(page, queries, sources, { onProgress: (i, n) => console.log(`  ${i}/${n}`) });
      return send(res, 200, { results });
    } catch (e) {
      console.error("[오류]", e && e.message);
      return send(res, 500, { error: e && e.message ? String(e.message).slice(0, 300) : "조회 중 오류가 발생했습니다." });
    } finally {
      busy = false;
      await closePage?.().catch(() => {});
    }
  }
  if (req.method === "POST" && req.url === "/shopee/shop") {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: "요청 형식이 올바르지 않습니다." }); }
    // 샵·카테고리 주소(url) 또는 키워드 검색(keyword + market)
    const built = body.keyword ? buildSearchUrl(body.market, body.keyword, body.mode) : buildShopUrl(body.url, body.mode);
    if (built.error) return send(res, 400, { error: built.error });
    const limit = Math.min(Math.max(Number(body.limit) || 20, 1), 40);
    if (busy) return send(res, 429, { error: "이미 조회 중입니다. 끝난 뒤 다시 시도하세요." });
    busy = true;
    let ctx = null;
    try {
      console.log(`[쇼피 ${built.market}] ${body.mode} · 최대 ${limit}개 · 브라우저 창이 열립니다. 로그인·보안 확인이 나오면 직접 처리하세요.`);
      ctx = await launchPersistent(join(dirname(fileURLToPath(import.meta.url)), ".profile"), localeFor(built.market));
      const page = ctx.pages()[0] ?? (await ctx.newPage());
      const out = await collectShop(page, built.url, { limit, log: (m) => console.log("  " + m) });
      return send(res, 200, out);
    } catch (e) {
      console.error("[오류]", e && e.message);
      return send(res, 500, { error: e && e.message ? String(e.message).slice(0, 300) : "쇼피 수집 중 오류가 발생했습니다." });
    } finally {
      busy = false;
      await ctx?.close().catch(() => {});
    }
  }
  send(res, 404, { error: "없는 주소입니다." });
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("  소싱레이더 최저가 조회 도우미가 켜졌습니다.");
  console.log(`  주소: http://localhost:${PORT}`);
  console.log(`  토큰: ${token}`);
  console.log("");
  console.log("  웹 화면의 [설정] → 최저가 조회 도우미에 위 주소와 토큰을 붙여 넣으세요.");
  console.log("  이 창을 닫으면 도우미도 꺼집니다.");
});

const shutdown = async () => { await browser?.close().catch(() => {}); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
