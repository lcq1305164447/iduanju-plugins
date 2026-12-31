// 海角情 (haijiaolove.xyz) idj1 视频插件
// 站点是 WordPress；列表/搜索走 wp-json REST，详情页解析 iframe。
// 播放：abyssplayer 的流信息加密在播放器页的 datas 里，这里用纯 JS 解密并推导 sora 直链（明文 mp4）。

const BASE = 'https://www.haijiaolove.xyz';
const PLAYER = 'https://player.abyssplayer.com';
const PEE = 'https://peeplayer.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const REFERER = BASE + '/';
const PAGE_SIZE = 24;

const CATEGORIES = [
  { id: 'latest', name: '最新', group: '全部' },
  { id: '48', name: '海角母子', group: '分类' },
  { id: '49', name: '海角父女', group: '分类' },
  { id: '50', name: '海角姐弟', group: '分类' },
  { id: '58', name: '海角嫂子', group: '分类' },
  { id: '355', name: '海角人妻', group: '分类' },
  { id: '323', name: '海角原创', group: '分类' },
  { id: '357', name: '海角合集', group: '分类' },
  { id: '477', name: '海角短剧', group: '分类' },
  { id: '368', name: '海角视频', group: '分类' },
];

function fail(code, msg) {
  throw host.error(code, msg);
}
function text(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}
function unescapeHtml(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (_m, n) { return String.fromCharCode(Number(n)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_m, n) { return String.fromCharCode(parseInt(n, 16)); });
}
function cleanText(s) {
  return unescapeHtml(String(s === undefined || s === null ? '' : s).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/* ---------------- 字节工具 ---------------- */
function utf8Bytes(s) {
  const out = [];
  const str = String(s);
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(i + 1);
      if (c2 >= 0xdc00 && c2 <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return out;
}
function utf8Str(bytes) {
  let s = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i++];
    if (b < 0x80) s += String.fromCharCode(b);
    else if (b >= 0xc0 && b < 0xe0 && i < bytes.length) {
      s += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if (b >= 0xe0 && b < 0xf0 && i + 1 < bytes.length) {
      s += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else if (b >= 0xf0 && i + 2 < bytes.length) {
      let cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
      cp -= 0x10000;
      s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else s += String.fromCharCode(b);
  }
  return s;
}
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64encode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_CHARS.charAt(a >> 2);
    out += B64_CHARS.charAt(((a & 3) << 4) | (b >> 4));
    out += i + 1 < bytes.length ? B64_CHARS.charAt(((b & 15) << 2) | (c >> 6)) : '=';
    out += i + 2 < bytes.length ? B64_CHARS.charAt(c & 63) : '=';
  }
  return out;
}
function b64decode(str) {
  const clean = String(str).replace(/[^A-Za-z0-9+/]/g, '');
  const out = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64_CHARS.indexOf(clean.charAt(i));
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}
function asciiBytes(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff);
  return out;
}

/* ---------------- MD5（支持字节数组） ---------------- */
const MD5_S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
const MD5_K = [];
for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;

function md5hex(input) {
  const msg = typeof input === 'string' ? utf8Bytes(input) : input;
  const len = msg.length;
  const total = (((len + 8) >> 6) + 1) * 64;
  const buf = new Uint8Array(total);
  for (let i = 0; i < len; i++) buf[i] = msg[i];
  buf[len] = 0x80;
  const bitLen = len * 8;
  buf[total - 8] = bitLen & 0xff;
  buf[total - 7] = (bitLen >>> 8) & 0xff;
  buf[total - 6] = (bitLen >>> 16) & 0xff;
  buf[total - 5] = (bitLen >>> 24) & 0xff;
  buf[total - 4] = Math.floor(bitLen / 4294967296) & 0xff;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      M[i] = (buf[off + i * 4]) | (buf[off + i * 4 + 1] << 8) | (buf[off + i * 4 + 2] << 16) | (buf[off + i * 4 + 3] << 24);
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << MD5_S[i]) | (F >>> (32 - MD5_S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const words = [a0, b0, c0, d0];
  let hex = '';
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const b = (words[i] >>> (j * 8)) & 0xff;
      hex += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return hex;
}

/* ---------------- AES-256 CTR（纯 JS） ---------------- */
const AES_SBOX = [];
const AES_INV_SBOX = [];
(function () {
  function mul(a, b) {
    let p = 0;
    for (let i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>= 1;
    }
    return p;
  }
  function inv(a) {
    if (!a) return 0;
    for (let b = 1; b < 256; b++) if (mul(a, b) === 1) return b;
    return 0;
  }
  for (let i = 0; i < 256; i++) {
    const s = inv(i);
    let x = s ^ ((s << 1) | (s >> 7)) ^ ((s << 2) | (s >> 6)) ^ ((s << 3) | (s >> 5)) ^ ((s << 4) | (s >> 4));
    x = (x ^ 0x63) & 0xff;
    AES_SBOX[i] = x;
    AES_INV_SBOX[x] = i;
  }
})();
const AES_RCON = [0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36,0x6c,0xd8,0xab,0x4d];
function aesXtime(a) { return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff; }
function aesGmul(a, b) {
  let p = 0;
  while (b) {
    if (b & 1) p ^= a;
    a = aesXtime(a);
    b >>= 1;
  }
  return p;
}
function aesKeyExpansion256(key) {
  const rk = new Uint8Array(240);
  for (let i = 0; i < 32; i++) rk[i] = key[i];
  for (let i = 32, r = 0; i < 240; i += 4) {
    let t0 = rk[i - 4], t1 = rk[i - 3], t2 = rk[i - 2], t3 = rk[i - 1];
    if (i % 32 === 0) {
      const tmp = t0;
      t0 = AES_SBOX[t1] ^ AES_RCON[r++];
      t1 = AES_SBOX[t2];
      t2 = AES_SBOX[t3];
      t3 = AES_SBOX[tmp];
    } else if (i % 32 === 16) {
      t0 = AES_SBOX[t0]; t1 = AES_SBOX[t1]; t2 = AES_SBOX[t2]; t3 = AES_SBOX[t3];
    }
    rk[i] = rk[i - 32] ^ t0;
    rk[i + 1] = rk[i - 31] ^ t1;
    rk[i + 2] = rk[i - 30] ^ t2;
    rk[i + 3] = rk[i - 29] ^ t3;
  }
  return rk;
}
function aesEncryptBlock256(s, rk) {
  for (let i = 0; i < 16; i++) s[i] ^= rk[i];
  for (let r = 1; r <= 14; r++) {
    for (let i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]];
    let t;
    t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    if (r < 14) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4, a = s[i], b = s[i + 1], c2 = s[i + 2], d = s[i + 3];
        s[i] = aesGmul(a, 2) ^ aesGmul(b, 3) ^ c2 ^ d;
        s[i + 1] = a ^ aesGmul(b, 2) ^ aesGmul(c2, 3) ^ d;
        s[i + 2] = a ^ b ^ aesGmul(c2, 2) ^ aesGmul(d, 3);
        s[i + 3] = aesGmul(a, 3) ^ b ^ c2 ^ aesGmul(d, 2);
      }
    }
    for (let i = 0; i < 16; i++) s[i] ^= rk[r * 16 + i];
  }
}
function aesCtrCrypt(data, key, counter) {
  const rk = aesKeyExpansion256(key);
  const out = new Uint8Array(data.length);
  const ctr = new Uint8Array(16);
  for (let i = 0; i < 16; i++) ctr[i] = counter[i];
  for (let off = 0; off < data.length; off += 16) {
    const ks = new Uint8Array(16);
    for (let i = 0; i < 16; i++) ks[i] = ctr[i];
    aesEncryptBlock256(ks, rk);
    const n = Math.min(16, data.length - off);
    for (let i = 0; i < n; i++) out[off + i] = data[off + i] ^ ks[i];
    // 128-bit big-endian counter increment
    for (let i = 15; i >= 0; i--) {
      ctr[i] = (ctr[i] + 1) & 0xff;
      if (ctr[i] !== 0) break;
    }
  }
  return out;
}

/* ---------------- HTTP ---------------- */
async function http(url, options) {
  options = options || {};
  const headers = {
    Accept: options.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'User-Agent': UA,
    Referer: options.referer || REFERER,
  };
  if (options.headers) {
    for (const k of Object.keys(options.headers)) headers[k] = options.headers[k];
  }
  try {
    return await host.http.request({
      url: url,
      method: options.method || 'GET',
      headers: headers,
      body: options.body,
      timeout: options.timeout || 25000,
      cloudflare: 'auto',
      redirect: 'follow',
    });
  } catch (e) {
    if (e && e.code) throw e;
    fail('E_NETWORK', (e && e.message) || '网络请求失败');
  }
}
function bodyText(res) {
  if (!res) return '';
  return typeof res.body === 'string' ? res.body : '';
}

/* ---------------- 列表 / 搜索 ---------------- */
function toItem(p) {
  if (!p || !p.id) return null;
  const title = cleanText(p.title && p.title.rendered) || String(p.id);
  let cover = '';
  try {
    const emb = p._embedded && p._embedded['wp:featuredmedia'];
    if (emb && emb[0]) {
      cover = text(emb[0].source_url);
      if (!cover && emb[0].media_details && emb[0].media_details.sizes) {
        const sizes = emb[0].media_details.sizes;
        const pick = sizes.medium_large || sizes.large || sizes.full || sizes.medium;
        if (pick) cover = text(pick.source_url);
      }
    }
  } catch (_) { cover = ''; }
  const item = { id: idFromLink(p.link, p.id), title: title };
  if (cover) item.cover = cover;
  const date = text(p.date).slice(0, 10);
  if (date) item.remarks = date;
  return item;
}
function idFromLink(link, fallbackId) {
  const s = text(link);
  const m = /haijiaolove\.xyz\/([^\/]+)\/(\d+)\.html/.exec(s);
  if (m) return m[1] + '/' + m[2];
  return String(fallbackId || '');
}
async function wpPosts(params) {
  const q = ['per_page=' + PAGE_SIZE, 'page=' + params.page];
  if (params.cats) q.push('categories=' + encodeURIComponent(params.cats));
  if (params.search) q.push('search=' + encodeURIComponent(params.search));
  q.push('_embed=wp:featuredmedia');
  q.push('_fields=id,link,title,date,_links,_embedded');
  const url = BASE + '/wp-json/wp/v2/posts?' + q.join('&');
  const res = await http(url, { headers: { Accept: 'application/json' }, referer: REFERER });
  if (res.status === 400) return { items: [], page: params.page, hasMore: false };
  if (res.status < 200 || res.status >= 300) fail('E_HTTP', '站点返回 ' + res.status);
  let data;
  try { data = JSON.parse(bodyText(res)); } catch (_) { fail('E_PARSE', '列表数据解析失败'); }
  if (!Array.isArray(data)) return { items: [], page: params.page, hasMore: false };
  const items = [];
  const seen = new Set();
  for (const p of data) {
    const it = toItem(p);
    if (!it || seen.has(it.id)) continue;
    seen.add(it.id);
    items.push(it);
  }
  const more = items.length >= PAGE_SIZE;
  const out = { items: items, page: params.page, hasMore: more };
  if (more) out.nextOffset = params.page * PAGE_SIZE;
  return out;
}

async function home() {
  return {
    categories: CATEGORIES.map(function (c) { return { id: c.id, name: c.name, group: c.group }; }),
  };
}

async function category(input) {
  input = input || {};
  const id = text(input.id) || 'latest';
  let page = Math.max(1, Math.floor(Number(input.page) || 1));
  if (input.offset !== undefined && input.offset !== null && Number.isFinite(Number(input.offset))) {
    page = Math.floor(Math.max(0, Number(input.offset)) / PAGE_SIZE) + 1;
  }
  const cat = CATEGORIES.find(function (c) { return c.id === id; });
  if (!cat) fail('E_NOT_FOUND', '未知分类');
  return wpPosts({ page: page, cats: id === 'latest' ? '' : id });
}

async function search(input) {
  input = input || {};
  const kw = text(input.keyword);
  let page = Math.max(1, Math.floor(Number(input.page) || 1));
  if (input.offset !== undefined && input.offset !== null && Number.isFinite(Number(input.offset))) {
    page = Math.floor(Math.max(0, Number(input.offset)) / PAGE_SIZE) + 1;
  }
  if (!kw) return { items: [], page: page, hasMore: false };
  if (kw.length > 80) fail('E_PARSE', '搜索关键词过长');
  return wpPosts({ page: page, search: kw });
}

async function suggestions(input) {
  input = input || {};
  const kw = text(input.keyword);
  if (!kw) return { items: [] };
  const n = Math.min(Math.max(Number(input.limit) || 8, 1), 20);
  try {
    const r = await search({ keyword: kw, page: 1 });
    return { items: r.items.slice(0, n) };
  } catch (_) {
    return { items: [] };
  }
}

/* ---------------- 详情 ---------------- */
function episodeFromUrl(src) {
  let s = text(src);
  if (!s) return null;
  if (s.indexOf('//') === 0) s = 'https:' + s;
  const um = /^(?:https?:)?\/\/([^\/?#]+)([^?#]*)/i.exec(s);
  if (!um) return null;
  const host = um[1].toLowerCase();
  const pathname = um[2] || '/';
  if (host.indexOf('abyssplayer') >= 0) {
    const slug = pathname.replace(/^\/+/, '').split('/')[0];
    return slug ? { id: 'abyss:' + slug, slug: slug } : null;
  }
  if (host.indexOf('peeplayer') >= 0) {
    const pm = /\/e\/([A-Za-z0-9_-]+)/.exec(pathname);
    const slug = pm ? pm[1] : pathname.replace(/^\/+/, '');
    return slug ? { id: 'pee:' + slug, slug: slug } : null;
  }
  return null;
}

// 短剧文章的「选集」按钮：<a class="episode-btn" data-video-url="...">N</a>
function parseEpisodeButtons(html) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*\bdata-video-url\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const ep = episodeFromUrl(unescapeHtml(m[1]));
    if (!ep || seen.has(ep.id)) continue;
    seen.add(ep.id);
    const num = cleanText(m[2]);
    const name = /^\d+$/.test(num) ? '第' + num + '集' : (num || '第' + (out.length + 1) + '集');
    out.push({ id: ep.id, name: name });
  }
  return out;
}

function parseIframes(html) {
  const frames = [];
  // 兼容双引号、单引号、无引号三种 src 写法
  const iframeRe = /<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;
  let m;
  while ((m = iframeRe.exec(html))) {
    const src = m[1] || m[2] || m[3] || '';
    if (src) frames.push({ pos: m.index, src: unescapeHtml(src) });
  }
  // 标题（h2/h3）与 iframe 配对
  const heads = [];
  const headRe = /<h([23])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hm;
  while ((hm = headRe.exec(html))) {
    const t = cleanText(hm[2]);
    if (t) heads.push({ pos: hm.index, text: t });
  }
  const out = [];
  const seen = new Set();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    let src = f.src;
    if (src.indexOf('//') === 0) src = 'https:' + src;
    // 不用 new URL（插件沙箱里没有 URL 构造器），正则拆 host 和 path
    let host = '';
    let pathname = '/';
    const um = /^(?:https?:)?\/\/([^\/?#]+)([^?#]*)/i.exec(src);
    if (!um) continue;
    host = um[1].toLowerCase();
    pathname = um[2] || '/';
    let slug = '';
    let playerType = 'abyss';
    if (host.indexOf('abyssplayer') >= 0) {
      playerType = 'abyss';
      slug = pathname.replace(/^\/+/, '').split('/')[0];
    } else if (host.indexOf('peeplayer') >= 0) {
      playerType = 'pee';
      const pm = /\/e\/([A-Za-z0-9_-]+)/.exec(pathname);
      slug = pm ? pm[1] : pathname.replace(/^\/+/, '');
    } else {
      continue;
    }
    if (!slug || seen.has(playerType + ':' + slug)) continue;
    seen.add(playerType + ':' + slug);
    let name = '';
    for (let k = 0; k < heads.length; k++) {
      if (heads[k].pos < f.pos) name = heads[k].text; else break;
    }
    if (!name) name = '第' + (out.length + 1) + '集';
    out.push({ id: playerType + ':' + slug, name: name });
  }
  return out;
}

async function detail(input) {
  input = input || {};
  const key = text(input.id);
  const m = /^([a-z0-9_-]+)\/(\d+)$/i.exec(key);
  if (!m) fail('E_PARSE', '作品 ID 无效');
  const pageUrl = BASE + '/' + m[1] + '/' + m[2] + '.html';
  const res = await http(pageUrl, { referer: REFERER });
  if (res.status === 404) fail('E_NOT_FOUND', '页面不存在');
  if (res.status < 200 || res.status >= 300) fail('E_HTTP', '站点返回 ' + res.status);
  const html = bodyText(res);
  if (!html || html.length < 500) fail('E_PARSE', '站点返回内容不是有效页面');

  let title = '';
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) title = cleanText(h1[1]);
  if (!title) {
    const ogt = /<meta\s+property="og:title"\s+content="([^"]*)"/i.exec(html);
    if (ogt) title = cleanText(ogt[1]);
  }
  if (!title) {
    const tm = /<title>([\s\S]*?)<\/title>/i.exec(html);
    if (tm) title = cleanText(tm[1]);
  }
  title = title.replace(/\s*-\s*海角[^-]*(?:\s*-\s*海角情)?\s*$/, '').replace(/\s*-\s*海角情\s*$/, '').trim();

  let cover = '';
  const ogi = /<meta\s+property="og:image"\s+content="([^"]*)"/i.exec(html);
  if (ogi) cover = unescapeHtml(ogi[1]);

  let desc = '';
  const md = /<meta\s+name="description"\s+content="([^"]*)"/i.exec(html);
  if (md) desc = unescapeHtml(md[1]);
  if (!desc) {
    const ogd = /<meta\s+property="og:description"\s+content="([^"]*)"/i.exec(html);
    if (ogd) desc = unescapeHtml(ogd[1]);
  }
  const dateM = /<meta\s+property="article:published_time"\s+content="([^"]*)"/i.exec(html);
  if (dateM) desc += '\n时间：' + dateM[1].slice(0, 10);
  desc += '\n来源：' + pageUrl;

  let episodes = parseEpisodeButtons(html);
  if (!episodes.length) episodes = parseIframes(html);
  if (!episodes.length) fail('E_NOT_FOUND', '未找到可播放的视频');

  return {
    title: title || key,
    cover: cover,
    desc: desc,
    lines: [{ name: '默认线路', episodes: episodes }],
  };
}

/* ---------------- 播放 ---------------- */
function parseDatas(html) {
  const m = /const\s+datas\s*=\s*"([^"]+)"/.exec(html);
  if (!m) return null;
  const raw = b64decode(m[1]);
  const rawStr = (function () {
    let s = '';
    for (let i = 0; i < raw.length; i++) s += String.fromCharCode(raw[i]);
    return s;
  })();
  try {
    return JSON.parse(rawStr);
  } catch (_) {
    return null;
  }
}
function toBinaryString(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) bytes.push(str.charCodeAt(i) & 0xff);
  return bytes;
}
function resolveSources(datas) {
  const keyStr = md5hex(String(datas.user_id) + ':' + String(datas.slug) + ':' + String(datas.md5_id));
  const keyBytes = asciiBytes(keyStr);
  const counter = keyBytes.slice(0, 16);
  const mediaBytes = toBinaryString(String(datas.media || ''));
  const plainBytes = aesCtrCrypt(mediaBytes, keyBytes, counter);
  let info;
  try {
    info = JSON.parse(utf8Str(plainBytes));
  } catch (_) {
    fail('E_PARSE', '流信息解密失败');
  }
  const mp4 = info && info.mp4;
  const sources = (mp4 && Array.isArray(mp4.sources)) ? mp4.sources : [];
  const streams = [];
  for (const s of sources) {
    if (!s || !s.status || !s.size || !s.res_id || !s.sub) continue;
    if (String(s.codec || '').toLowerCase() !== 'h264') continue;
    // res_id 3/4/5 = 480p/720p/1080p；res_id 7(1440p) 在 CDN 上 404，跳过
    if (Number(s.res_id) !== 3 && Number(s.res_id) !== 4 && Number(s.res_id) !== 5) continue;
    const size = String(s.size);
    const digits = [];
    for (let i = 0; i < size.length; i++) digits.push(Number(size.charAt(i)) | 0);
    const tokKey = md5hex(digits);
    const tokKeyBytes = asciiBytes(tokKey);
    const plain = '/mp4/' + String(datas.md5_id) + '/' + String(s.res_id) + '/' + size + '?v=' + String(datas.slug);
    const ct = aesCtrCrypt(utf8Bytes(plain), tokKeyBytes, tokKeyBytes.slice(0, 16));
    const inner = b64encode(ct).replace(/=+$/g, '');
    const token = b64encode(asciiBytes(inner)).replace(/=+$/g, '');
    const host = String(s.sub) + '.sssrr.org';
    const url = 'https://' + host + '/sora/' + size + '/' + token;
    streams.push({
      name: text(s.label) || (String(s.res_id) === '5' ? '1080p' : '720p'),
      url: url,
      format: 'mp4',
      headers: {
        Referer: PLAYER + '/',
        'User-Agent': UA,
      },
    });
  }
  // 高清在前
  function rank(name) {
    if (name.indexOf('1080') >= 0) return 3;
    if (name.indexOf('720') >= 0) return 2;
    if (name.indexOf('480') >= 0) return 1;
    return 0;
  }
  streams.sort(function (a, b) { return rank(b.name) - rank(a.name); });
  return streams;
}

async function playPee(slug) {
  const pageUrl = PEE + '/e/' + slug;
  const res = await http(pageUrl, { referer: PEE + '/', headers: { Accept: 'text/html,*/*' } });
  if (res.status === 404) fail('E_NOT_FOUND', '视频不存在');
  if (res.status < 200 || res.status >= 300) fail('E_HTTP', '播放器返回 ' + res.status);
  const html = bodyText(res);
  const stokM = /var\s+STOK\s*=\s*"([^"]+)"/.exec(html);
  const msgM = /var\s+MSG_ID\s*=\s*(\d+)/.exec(html);
  if (!stokM || !msgM) fail('E_PARSE', '播放器数据解析失败');
  const stok = stokM[1];
  const msgId = msgM[1];
  const url = PEE + '/m/' + msgId + '/native.m3u8?t=' + encodeURIComponent(stok);
  return {
    streams: [{
      name: '原生 HLS',
      url: url,
      format: 'hls',
      headers: {
        Referer: PEE + '/',
        'User-Agent': UA,
      },
    }],
  };
}

async function play(input) {
  input = input || {};
  const raw = text(input.episodeId) || text(input.id);
  if (!raw) fail('E_PARSE', '播放 ID 无效');
  const parts = raw.split(':');
  const type = parts.length > 1 ? parts[0] : 'abyss';
  const slug = parts.length > 1 ? parts.slice(1).join(':') : raw;
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(slug)) fail('E_PARSE', '视频 ID 无效');
  if (type === 'pee') return playPee(slug);

  const playerUrl = PLAYER + '/' + slug;
  const res = await http(playerUrl, { referer: REFERER, headers: { Accept: 'text/html,*/*' } });
  if (res.status === 404) fail('E_NOT_FOUND', '视频不存在');
  if (res.status < 200 || res.status >= 300) fail('E_HTTP', '播放器返回 ' + res.status);
  const html = bodyText(res);
  const datas = parseDatas(html);
  if (!datas || !datas.media) fail('E_PARSE', '播放器数据解析失败');

  const streams = resolveSources(datas);
  if (!streams.length) fail('E_NOT_FOUND', '未找到可用播放源');
  return { streams: streams };
}

export default { home, category, search, suggestions, detail, play };
