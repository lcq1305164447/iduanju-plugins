// AI淫航（www.aiyinhangko.buzz）i短剧 idj1 插件
// 站点结构（2026-12-30 实测）：MacCMS 风格 SSR，内容源为黄果站。
//   板块：AI成人短剧 /aidj/AIcrdj/、AI成人漫剧 /aidj/AIcrmj/、
//         AI换脸 /aidj/AIhl/、AI魔改 /aidj/AImg/（导航后两项被注释但页面在）
//         分页 /aidj/{key}/page/N/，每页 24 张 card 卡片，pager 只有窗口+下一页
//   首页 /home/：本周精选轮播（hero-slide 5 部）+ 短剧/漫剧各一行
//   热播榜：/search/-------------/?wd=&by=hits（站方筛选的热度排序）
//   搜索：/search/{kw}----------{page}---/，卡片同构
//   详情：/detail/{id}/ watch-title/detail-poster/hero-meta（更新至N集·播放量·类型）
//         /tagbar 标签/watch-desc 简介，选集 /play/{id}-1-{ep}/
//   播放：player_data.url「黄果影片ID|集数」，dx150-edge-v1 加密通道向
//         huangguoai.com 取流（ECDH P-256+HKDF+AES-GCM 纯 JS）；付费/登录只报告
//   封面：media.hgpicimg.cc 明文 JPEG 原图（实测 1086x1448/473KB 高清），无防盗链
//   站方列表无评分/热度字段，tags 只给类型、playCount 不喂（详情页有播放量）
//   备用域名（实测完整站，设置可切换）：www.aiyinhangko.buzz（用户给定）/
//     aiyinhangko.buzz / www.aiyinhang.buzz / aiyinhang.buzz；
//     aiyinhang.cc 只是中转页、aiyinhang.xyz 无站，未放进设置
//   列表过滤明显以未成年为卖点的标题（高三/高中生/萝莉等）

const HOSTS = ['www.aiyinhangko.buzz', 'aiyinhangko.buzz', 'www.aiyinhang.buzz', 'aiyinhang.buzz'];
const UA = 'Mozilla/5.0 (Linux; Android 14; vivo V2244A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const HG_ORIGINS = ['https://huangguoai.com', 'https://huangguoai.io'];

function siteHost() {
  let h = '';
  try { h = (host.settings && host.settings.host) || ''; } catch (e) { h = ''; }
  h = String(h).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return HOSTS.indexOf(h) >= 0 ? h : HOSTS[0];
}
let currentHost = '';
function base() { return 'https://' + (currentHost || siteHost()); }
function headers(extra) {
  const h = { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: base() + '/home/' };
  if (extra) for (const k in extra) h[k] = extra[k];
  return h;
}
async function getText(url, referer) {
  // 主站挂了自动轮换备用域名，哪个通就记住哪个
  const start = siteHost();
  const order = [start].concat(HOSTS.filter(function (h) { return h !== start; }));
  let lastStatus = '无响应';
  for (let i = 0; i < order.length; i++) {
    const h = order[i];
    const u = url.replace(/^https:\/\/[^/]+/, 'https://' + h);
    try {
      const res = await host.http.request({
        method: 'GET', url: u,
        headers: headers({ Referer: 'https://' + h + '/home/' }),
        timeout: 15000, cloudflare: 'auto',
      });
      if (res && res.status === 200 && res.body) {
        currentHost = h;
        return String(res.body || '');
      }
      lastStatus = res ? res.status : '无响应';
    } catch (e) { lastStatus = (e && e.message) || '网络错误'; }
  }
  throw host.error('E_HTTP', '四个域名都打不开（最后状态 ' + lastStatus + '），站点可能暂时挂了，稍后再试');
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#43;/g, '+').replace(/&amp;/g, '&');
}
function stripTags(s) { return decodeEntities(String(s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(); }

// ---- 卡片解析（分类/搜索/榜单同构 a.card） ----
// 字段按 App 实际读取形态喂：tags[0]=类型，remarks 只放「更新至N集/全N集」；
// 站方列表无评分/热度，tags[1]/playCount 不喂，类型绝不给「…」占位。
const MINOR_RE = /未成年|萝莉|幼女|小学生|初中生|高中生|高一女生|高二女生|高三|学生妹|女童|男童|儿童色|幼齿/;
function parseCards(html, typeName) {
  const items = [];
  const seen = {};
  const blocks = String(html).split('<a class="card"');
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    const hrefM = b.match(/href="\/detail\/(\d+)\/"/);
    if (!hrefM || seen[hrefM[1]]) continue;
    const titleM = b.match(/card-title">([\s\S]*?)<\/div>/);
    const title = titleM ? stripTags(titleM[1]) : '';
    if (!title || MINOR_RE.test(title)) continue;
    seen[hrefM[1]] = 1;
    const item = { id: hrefM[1], title };
    const cover = b.match(/card-poster"><img src="(https?:\/\/[^"]+)"/);
    if (cover) {
      item.cover = decodeEntities(cover[1]);
      item.coverHeaders = { Referer: base() + '/' };
    }
    item.tags = [typeName || 'AI短剧'];
    const eps = b.match(/card-eps">([^<]+)</);
    if (eps) {
      const flag = stripTags(eps[1]);
      const n = flag.match(/更新至\s*(\d+)\s*集/) || flag.match(/全\s*(\d+)\s*集/);
      if (n) {
        item.episodeCount = parseInt(n[1], 10);
        item.remarks = (flag.indexOf('全') >= 0 ? '全' : '更新至') + n[1] + '集';
      }
    }
    const brief = b.match(/card-brief">([\s\S]*?)<\/p>/);
    if (brief) item.desc = stripTags(brief[1]);
    item.orientation = 'portrait';
    items.push(item);
  }
  return items;
}
function hasNextPage(html) { return String(html).indexOf('下一页') >= 0; }

// ---- 分类：编辑式首页（group 触发轮播 + 横滑行） ----
const GROUP = 'AI淫航';
const BOARDS = {
  AIcrdj: 'AI成人短剧', AIcrmj: 'AI成人漫剧', AIhl: 'AI换脸', AImg: 'AI魔改',
};
const CATEGORIES = [
  { id: 'featured', name: '精选推荐', group: GROUP, isHome: true, isRank: true },
  { id: 'newest', name: '最近上新', group: GROUP },
  { id: 'AIcrdj', name: 'AI成人短剧', group: GROUP },
  { id: 'AIcrmj', name: 'AI成人漫剧', group: GROUP },
  { id: 'AIhl', name: 'AI换脸', group: GROUP },
  { id: 'AImg', name: 'AI魔改', group: GROUP },
  { id: 'hot', name: '热播榜', group: GROUP, isRank: true },
];

async function boardList(key, page) {
  const path = '/aidj/' + key + '/';
  const url = base() + path + (page > 1 ? 'page/' + page + '/' : '');
  const html = await getText(url, base() + '/home/');
  return { items: parseCards(html, BOARDS[key]), page, hasMore: hasNextPage(html) };
}

function parseHero(html) {
  const items = [];
  const blocks = String(html).split('<div class="hero-slide">');
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    const hrefM = b.match(/href="\/detail\/(\d+)\/"/);
    const titleM = b.match(/hero-title">([\s\S]*?)<\/h2>/);
    if (!hrefM || !titleM) continue;
    const title = stripTags(titleM[1]);
    if (!title || MINOR_RE.test(title)) continue;
    const item = { id: hrefM[1], title, rank: items.length + 1 };
    const cover = b.match(/hero-poster">\s*<img src="(https?:\/\/[^"]+)"/);
    if (cover) {
      item.cover = decodeEntities(cover[1]);
      item.coverHeaders = { Referer: base() + '/' };
    }
    let typeName = 'AI成人短剧';
    const meta = b.match(/hero-meta">([\s\S]*?)<\/div>/);
    if (meta) {
      const spans = [];
      const re = /<span>([^<]+)<\/span>/g;
      let m;
      while ((m = re.exec(meta[1]))) spans.push(stripTags(m[1]));
      spans.forEach(sp => {
        const n = sp.match(/(\d+)\s*集/);
        if (n) {
          item.episodeCount = parseInt(n[1], 10);
          item.remarks = '更新至' + n[1] + '集';
        } else if (sp) typeName = sp;
      });
    }
    item.tags = [typeName];
    const desc = b.match(/hero-desc">([\s\S]*?)<\/p>/);
    if (desc) item.desc = stripTags(desc[1]);
    item.orientation = 'portrait';
    items.push(item);
  }
  return items;
}

async function hotList(page) {
  const url = base() + '/search/-------------/?wd=&by=hits' + (page > 1 ? '&page=' + page : '');
  const html = await getText(url, base() + '/home/');
  const items = parseCards(html, 'AI短剧');
  items.forEach((it, i) => { it.rank = (page - 1) * 24 + i + 1; });
  return { items, page, hasMore: hasNextPage(html) };
}

async function categoryList(id, page) {
  page = Math.max(1, page || 1);
  if (BOARDS[id]) return boardList(id, page);
  if (id === 'hot') return hotList(page);
  if (id === 'featured') {
    if (page === 1) {
      const home = await getText(base() + '/home/', base() + '/home/');
      const hero = parseHero(home);
      const rest = await boardList('AIcrdj', 1);
      const seen = {};
      const items = [];
      hero.concat(rest.items).forEach(it => {
        if (seen[it.id]) return;
        seen[it.id] = 1;
        if (!it.rank) it.rank = items.length + 1;
        items.push(it);
      });
      return { items, page, hasMore: rest.hasMore };
    }
    const r = await boardList('AIcrdj', page);
    r.items.forEach((it, i) => { it.rank = (page - 1) * 24 + i + 1; });
    return r;
  }
  if (id === 'newest') {
    const pair = await Promise.all([boardList('AIcrdj', page), boardList('AIcrmj', page)]);
    const seen = {};
    const items = [];
    const maxLen = Math.max(pair[0].items.length, pair[1].items.length);
    for (let i = 0; i < maxLen; i++) {
      [pair[0].items[i], pair[1].items[i]].forEach(it => {
        if (!it || seen[it.id]) return;
        seen[it.id] = 1;
        items.push(it);
      });
    }
    return { items, page, hasMore: pair[0].hasMore || pair[1].hasMore };
  }
  throw host.error('E_UNSUPPORTED', '未知分类：' + id);
}

// ---- 搜索 ----
async function searchList(keyword, page) {
  page = Math.max(1, page || 1);
  const kw = String(keyword || '').trim();
  if (!kw) return { items: [], page, hasMore: false };
  const url = base() + '/search/' + encodeURIComponent(kw) + '----------' + page + '---/';
  const html = await getText(url, base() + '/home/');
  let items = parseCards(html, 'AI短剧');
  const hit = items.filter(it => it.title.indexOf(kw) >= 0);
  if (hit.length) items = hit;
  else if (items.length && kw.length >= 2) {
    items = items.filter(it => (it.desc || '').indexOf(kw) >= 0);
  }
  return { items, page, hasMore: hasNextPage(html) && items.length > 0 };
}

// ---- 详情 ----
async function detailOf(id) {
  const vid = String(id || '').match(/\d+/);
  if (!vid) throw host.error('E_PARSE', '解析不到作品 id');
  const html = await getText(base() + '/detail/' + vid[0] + '/', base() + '/home/');
  const titleM = html.match(/watch-title">([\s\S]*?)<\/h1>/);
  const title = titleM ? stripTags(titleM[1]) : '';
  if (!title) throw host.error('E_NOT_FOUND', '详情不存在或页面结构变了');
  const out = { id: vid[0], title };
  const cover = html.match(/detail-poster" src="(https?:\/\/[^"]+)"/);
  if (cover) {
    out.cover = decodeEntities(cover[1]);
    out.coverHeaders = { Referer: base() + '/' };
  }
  const descM = html.match(/watch-desc">([\s\S]*?)<\/div>/);
  if (descM) out.desc = stripTags(descM[1]);
  const tags = [];
  const meta = html.match(/hero-meta">([\s\S]*?)<\/div>/);
  if (meta) {
    const re = /<span>([^<]+)<\/span>/g;
    let m;
    while ((m = re.exec(meta[1]))) {
      const sp = stripTags(m[1]);
      const play = sp.match(/([\d.]+)\s*播放/);
      if (play) out.playCount = parseInt(play[1], 10);
      else if (!/集$/.test(sp) && sp && tags.indexOf(sp) < 0) tags.push(sp);
    }
  }
  const chipRe = /class="chip" href="\/search\/[^"]*">([^<]+)</g;
  let cm;
  while ((cm = chipRe.exec(html))) {
    const t = stripTags(cm[1]);
    if (t && tags.indexOf(t) < 0) tags.push(t);
  }
  if (tags.length) out.tags = tags;
  const epSet = {};
  const epRe = new RegExp('/play/' + vid[0] + '-\\d+-(\\d+)/', 'g');
  let em;
  while ((em = epRe.exec(html))) epSet[parseInt(em[1], 10)] = 1;
  let eps = Object.keys(epSet).map(Number).sort((a, b) => a - b);
  if (!eps.length) eps = [1];
  out.episodeCount = eps.length;
  out.lines = [{
    name: 'AI淫航',
    episodes: eps.map(n => ({ id: String(n), name: '第' + n + '集' })),
  }];
  return out;
}

// ---- 黄果 dx150-edge-v1 取流（纯 JS P-256） ----
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64enc(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}
function b64dec(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const out = []; let buf = 0, bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch); if (v < 0) continue;
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return out;
}
const b64url = (bytes) => b64enc(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hexToBytes = (h) => { const o = []; for (let i = 0; i < h.length; i += 2) o.push(parseInt(h.substr(i, 2), 16)); return o; };
const bytesToHex = (b) => b.map((x) => ('0' + x.toString(16)).slice(-2)).join('');

const P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const A = P - 3n;
const Gx = BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296');
const Gy = BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5');
const N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const mod = (x) => ((x % P) + P) % P;
function inv(x) {
  let r = 1n, baseB = mod(x), e = P - 2n;
  while (e > 0n) { if (e & 1n) r = (r * baseB) % P; baseB = (baseB * baseB) % P; e >>= 1n; }
  return r;
}
function addPt(p1, p2) {
  if (!p1) return p2; if (!p2) return p1;
  let lam;
  if (p1.x === p2.x) {
    if (mod(p1.y + p2.y) === 0n) return null;
    lam = mod((3n * p1.x * p1.x + A) * inv(2n * p1.y));
  } else lam = mod((p2.y - p1.y) * inv(p2.x - p1.x));
  const x = mod(lam * lam - p1.x - p2.x);
  return { x, y: mod(lam * (p1.x - x) - p1.y) };
}
function mulPt(k, pt) {
  let r = null, cur = pt;
  while (k > 0n) { if (k & 1n) r = addPt(r, cur); cur = addPt(cur, cur); k >>= 1n; }
  return r;
}
const bigToBytes = (x) => hexToBytes(x.toString(16).padStart(64, '0'));
const bytesToBig = (b) => BigInt('0x' + (bytesToHex(b) || '0'));

function hmacHex(keyBytes, dataBytes) {
  return host.crypto.hmac('sha256', bytesToHex(keyBytes), bytesToHex(dataBytes),
    { keyEncoding: 'hex', in: 'hex', out: 'hex' });
}
function hkdf(ikm, salt, infoStr) {
  const prk = hexToBytes(hmacHex(salt.length ? salt : new Array(32).fill(0), ikm));
  const info = Array.from(infoStr).map((c) => c.charCodeAt(0));
  return hexToBytes(hmacHex(prk, info.concat([1])));
}

async function hgPost(origin, url, bodyObj) {
  const res = await host.http.request({
    method: 'POST', url,
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      Referer: origin + '/', 'User-Agent': UA,
    },
    body: JSON.stringify(bodyObj), timeout: 20000,
  });
  let json = null;
  try { json = JSON.parse(res.body || 'null'); } catch (e) { /* keep null */ }
  return { status: res.status, json };
}
function unwrap(status, json) {
  if (status === 401 || status === 403) throw host.error('E_LOGIN_REQUIRED', '这一集需要登录/付费后观看，插件不绕过');
  if (status < 200 || status >= 300) throw host.error('E_HTTP', '取播放地址失败 HTTP ' + status);
  if (json && json.status === 1) return json.data;
  if (json && 'data' in json) return json.data;
  const msg = json && (json.msg || json.message || json.error);
  throw host.error('E_PARSE', msg ? String(msg) : '接口返回失败');
}
const sessions = {};
async function handshake(scope) {
  let lastErr = null;
  for (const origin of HG_ORIGINS) {
    try {
      let priv;
      do { priv = bytesToBig(hexToBytes(host.crypto.randomHex(32))) % N; } while (priv === 0n);
      const pub = mulPt(priv, { x: Gx, y: Gy });
      const pubBytes = [4].concat(bigToBytes(pub.x), bigToBytes(pub.y));
      const r = await hgPost(origin, origin + '/api/' + scope + '/request',
        { v: 1, type: 'hello', client_pub: b64url(pubBytes) });
      if (r.status !== 200 || !r.json || !r.json.server_pub) {
        lastErr = host.error('E_HTTP', '加密握手失败 HTTP ' + r.status);
        continue;
      }
      const h = r.json;
      const sp = b64dec(h.server_pub);
      const serverPt = { x: bytesToBig(sp.slice(1, 33)), y: bytesToBig(sp.slice(33, 65)) };
      const shared = mulPt(priv, serverPt);
      const ikm = bigToBytes(shared.x);
      const info = 'dx150-edge-v1\n' + scope + '\n' + h.site + '\n' + h.kid + '\n' + h.sid;
      const salt = b64dec(h.salt);
      const sess = {
        origin, info, kid: h.kid, sid: h.sid, seq: 0,
        reqKey: hkdf(ikm, salt, info + '\nreq'),
        resKey: hkdf(ikm, salt, info + '\nres'),
        offset: h.server_time - Math.floor(Date.now() / 1000),
      };
      sessions[scope] = sess;
      return sess;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || host.error('E_NETWORK', '加密握手失败');
}
async function edgeCall(scope, method, path, bodyObj) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const sess = sessions[scope] || await handshake(scope);
    sess.seq += 1;
    const seq = sess.seq;
    const ts = Math.floor(Date.now() / 1000) + sess.offset;
    const env = {
      method, path,
      body: bodyObj != null ? host.codec.base64Encode(JSON.stringify(bodyObj)) : '',
      content_type: bodyObj != null ? 'application/json' : '',
    };
    const nonce = [0, 0, 0, 0, 0, 0, 0, 0, (seq >>> 24) & 255, (seq >>> 16) & 255, (seq >>> 8) & 255, seq & 255];
    const ctB64 = host.crypto.aes({
      op: 'encrypt', mode: 'gcm', key: bytesToHex(sess.reqKey), keyEncoding: 'hex',
      iv: bytesToHex(nonce), ivEncoding: 'hex',
      aad: sess.info + '\nreq\n' + seq + '\n' + ts, aadEncoding: 'utf8',
      data: JSON.stringify({ request: env }), in: 'utf8', out: 'base64',
    });
    const r = await hgPost(sess.origin, sess.origin + '/api/' + scope + '/request', {
      v: 1, type: 'call', kid: sess.kid, sid: sess.sid, seq, ts,
      ciphertext: b64url(b64dec(ctB64)),
    });
    if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 409) {
      delete sessions[scope];
      if (attempt === 0) continue;
      throw host.error('E_HTTP', '加密会话失败 HTTP ' + r.status);
    }
    if (r.status !== 200 || !r.json || !r.json.ciphertext) {
      throw host.error('E_HTTP', '取播放地址失败 HTTP ' + r.status);
    }
    const pt = host.crypto.aes({
      op: 'decrypt', mode: 'gcm', key: bytesToHex(sess.resKey), keyEncoding: 'hex',
      iv: bytesToHex(nonce), ivEncoding: 'hex',
      aad: sess.info + '\nres\n' + seq + '\n' + ts, aadEncoding: 'utf8',
      data: b64enc(b64dec(r.json.ciphertext)), in: 'base64', out: 'utf8',
    });
    const inner = JSON.parse(pt);
    const bodyText = inner.body ? host.codec.base64Decode(inner.body) : '';
    let bodyJson = null;
    try { bodyJson = JSON.parse(bodyText || 'null'); } catch (e) { /* keep */ }
    return unwrap(inner.status || 200, bodyJson);
  }
  throw host.error('E_NETWORK', '请求失败，请重试');
}

// ---- 播放 ----
async function playOf(id, episodeId) {
  const vid = String(id || '').match(/\d+/);
  if (!vid) throw host.error('E_PARSE', '解析不到作品 id');
  const ep = parseInt(episodeId, 10) || 1;
  const playPage = await getText(
    base() + '/play/' + vid[0] + '-1-' + ep + '/',
    base() + '/detail/' + vid[0] + '/');
  const pdM = playPage.match(/player_data\s*=\s*(\{[^}]+\})/);
  let pd = null;
  if (pdM) { try { pd = JSON.parse(pdM[1]); } catch (e) { pd = null; } }
  const rawUrl = pd && pd.url ? String(pd.url) : '';
  if (/^https?:\/\//.test(rawUrl)) {
    return { streams: [{ name: '默认', url: rawUrl, format: /\.m3u8(\?|$)/.test(rawUrl) ? 'hls' : 'mp4', headers: headers() }] };
  }
  const hgM = rawUrl.match(/^(\d+)\|(\d+)$/);
  if (!hgM) throw host.error('E_PARSE', '播放页没有可解析的播放地址，源可能变了');
  const data = await edgeCall('playback', 'POST',
    '/api/videos/' + hgM[1] + '/episodes/' + hgM[2] + '/playback', {});
  const streams = [];
  const push = (name, url) => {
    if (url && typeof url === 'string') {
      streams.push({
        name, url,
        format: /\.m3u8(\?|$)/.test(url) ? 'hls' : 'mp4',
        headers: { Referer: HG_ORIGINS[0] + '/', 'User-Agent': UA },
      });
    }
  };
  if (data) {
    push('原画', data.video_url);
    push('HEVC', data.video_url_hevc);
    if (data.streams) { push('主线', data.streams.main); push('HEVC', data.streams.hevc); }
  }
  if (!streams.length) {
    const reason = data && (data.reason || data.msg || data.message || data.error);
    throw host.error('E_LOGIN_REQUIRED', reason ? String(reason) : '这一集需要登录/付费或暂无播放地址，插件不绕过');
  }
  return { streams };
}

export default {
  async home() {
    const first = await categoryList('featured', 1);
    return { categories: CATEGORIES, items: first.items };
  },
  async category({ id, page }) {
    const r = await categoryList(id, page);
    return r;
  },
  async search({ keyword, page }) {
    return searchList(keyword, page);
  },
  async detail({ id }) {
    return detailOf(id);
  },
  async play({ id, episodeId }) {
    return playOf(id, episodeId);
  },
};
