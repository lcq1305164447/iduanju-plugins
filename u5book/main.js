// 尤物百科（u5book.com）i短剧 idj1 插件
// 站点结构（2026-12-30 实测）：
//   导航：今日更新 /sort/today/、尤物热门 /sort/hot/、推特 /category/twitter/、
//     onlyfans /category/onlyfans/、糖心vlog /category/tangxin/、
//     麻豆女神 /category/madou/、尤物短剧 /category/duanju/、
//     尤物混剪 /category/hunjian/、尤物吃瓜 /category/chigua/、
//     尤物热搜 /hots/（榜单行无封面，封面用 /sort/hot/ 同 id 卡片补）、
//     UP主 /authors/（20/页，约20页）、标签 /tags/（100/页，约30页）
//   列表 SSR 卡片 post-list-item：/archives/{id}/、h2 标题、data-src 封面、
//     data-views-count 播放量（如 235.1w）、日期、分类、作者 /author/{id}/
//   封面：data-src 是 cloudfront 上的加密字节（非图片魔数），必须改走
//     站点 /og/img/?p=/upload_... 解密代理，实测 900x400 / 800x450 /
//     800x1416 等原图（横图为主），轮播直接用该原图，不拉伸小图
//   详情：/archives/{id}/，packer 混淆脚本里 /api/player/{token}/，
//     合集多集多个 player-shell；GET /api/player/{token}/{ts/2000}
//     返回 packer，解包取 video.url（相对 /center/m3u8/... HLS），
//     分片在 *.cloudfront.net。抽样多标题首/末集均免费直达，无付费墙
//   搜索：/posts/search/{kw}/、.../page/{n}/
//   UP主完整接入：peopleRank 分页（宿主「剧星榜」子tab）+ person 作品页；
//     首页另设「UP主」分组放热门 UP主横滑行（宿主分类上限 60，
//     全量 UP主不能全塞分类）。标签完整接入：filterPanel 按批分行
//     （宿主每行上限100、行数上限20，用 genre 分3批覆盖约30页标签）；
//     首页另设「标签」分组放常用标签横滑行。
//   备用域名：u5book.com（永久，默认）；cloudfront 镜像实测为完整站
//     （列表+详情）；u5book17.com 只是中转发布页，不是完整站，未放设置。
//     cloudfront 子域可能轮换，失效时回永久域名。

const HOSTS = [
  'abandon.qhieff.cc',
  'd3himqbk1hw6ua.cloudfront.net',
  'apple.qhieff.cc',
  'ability.qhieff.cc',
  'above.qhieff.cc',
  'u5book.com',
];
const UA = 'Mozilla/5.0 (Linux; Android 14; vivo V2244A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const BLOCKED = /(萝莉|幼女|未成年|小学生|中学生|高中生|学生妹|JK制服|校服诱惑|儿童|童颜巨乳)/;

let activeHost = '';
let lastSettingHost = null;
let hostBadUntil = {};
const REQ_TIMEOUT = 12000;
const MAX_NET = 1;
let netPausedUntil = 0;
let failStreak = 0;
const LIST_TTL = 5 * 60 * 1000;

function storageGet(k) {
  try { return (host.storage && host.storage.get) ? host.storage.get(k) : undefined; } catch (e) { return undefined; }
}
function storageSet(k, v) {
  try { if (host.storage && host.storage.set) host.storage.set(k, v); } catch (e) { /* 忽略存储上限/无权限 */ }
}
let savedHostLoaded = false;
let savedHostValue = '';
function rememberHost(h) {
  if (savedHostValue === h) return;
  savedHostValue = h;
  storageSet('u5_host', h);
}
function loadSavedHost() {
  if (savedHostLoaded) return;
  savedHostLoaded = true;
  const h = storageGet('u5_host');
  if (typeof h === 'string' && h !== 'u5book.com' && HOSTS.indexOf(h) >= 0) { activeHost = h; savedHostValue = h; }
}
function configuredHost() {
  let h = '';
  try { h = (host.settings && host.settings.host) || ''; } catch (e) { h = ''; }
  h = String(h).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  // 旧版默认 u5book.com 在当前网络会解析到内网被宿主拦截，自动改用新镜像
  if (h === 'u5book.com' || HOSTS.indexOf(h) < 0) h = HOSTS[0];
  if (lastSettingHost !== null && lastSettingHost !== h) {
    activeHost = '';
    rememberHost(h);
  }
  lastSettingHost = h;
  return h;
}
function base() { return 'https://' + (activeHost || configuredHost()); }
function headers(extra) {
  const h = { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: base() + '/' };
  if (extra) for (const k in extra) h[k] = extra[k];
  return h;
}

// ---- 解析结果缓存：内存 + host.storage（重启后仍可秒开/离线兜底）----
let cacheMem = null;
function loadCache() {
  if (cacheMem) return;
  cacheMem = {};
  const v = storageGet('u5_cache_v3');
  if (v && typeof v === 'object' && v.entries && typeof v.entries === 'object') cacheMem = v.entries;
}
function getFresh(key, ttl) {
  loadCache();
  const e = cacheMem[key];
  if (!e || !e.data) return null;
  if (ttl && Date.now() - e.t > ttl) return null;
  return e.data;
}
function getStale(key) {
  loadCache();
  const e = cacheMem[key];
  return (e && e.data) ? e.data : null;
}
function putCache(key, data) {
  try {
    loadCache();
    const raw = JSON.stringify(data);
    if (!raw || raw.length > 30000) return;
    cacheMem[key] = { t: Date.now(), data };
    let keys = Object.keys(cacheMem);
    if (keys.length > 36) {
      keys.sort((a, b) => (cacheMem[a].t || 0) - (cacheMem[b].t || 0));
      while (keys.length > 30) delete cacheMem[keys.shift()];
    }
    storageSet('u5_cache_v3', { entries: cacheMem });
  } catch (e) { /* 缓存失败不影响主流程 */ }
}

// ---- 网络并发闸门：最多 3 个请求同时在飞，满了等 1.2 秒就放弃返回缓存/空 ----
let netActive = 0;
let netWaiters = [];
function releaseNet() {
  const w = netWaiters.shift();
  if (w) { clearTimeout(w.timer); w.done(true); }
  else netActive--;
}
function limitedRequest(fn, waitMs) {
  return new Promise((resolve, reject) => {
    const start = () => { netActive++; Promise.resolve().then(fn).then(resolve, reject).then(() => releaseNet(), () => releaseNet()); };
    if (netActive < MAX_NET) { start(); return; }
    const w = { done: null, timer: null };
    w.timer = setTimeout(() => {
      const i = netWaiters.indexOf(w);
      if (i >= 0) netWaiters.splice(i, 1);
      resolve(null);
    }, waitMs || 1200);
    w.done = (ok) => { if (ok) start(); };
    netWaiters.push(w);
  });
}

// 每次调用只发 1 个请求、只试 1 个域名；失败后进入冷却并轮换下一个镜像。
// 宿主连续 3 次超时/拦截就会自动停用插件，所以绝不在一次调用里连撞多个域名，
// 冷却期内所有分类/榜单直接返回缓存或空，不再产生失败请求。
function rotateHostFrom(h) {
  const idx = HOSTS.indexOf(h);
  const next = HOSTS[(idx + 1) % HOSTS.length];
  activeHost = next;
  rememberHost(next);
}
function pauseAfterFail() {
  failStreak = Math.min(failStreak + 1, 5);
  const waits = [20000, 45000, 120000, 300000, 300000];
  netPausedUntil = Date.now() + waits[failStreak - 1];
}
async function getText(url, referer, opts) {
  opts = opts || {};
  if (Date.now() < netPausedUntil) throw host.error('E_NETWORK', '网络冷却中');
  const m = String(url || '').match(/^https?:\/\/([^/]+)(\/.*)?$/);
  if (!m) throw host.error('E_NETWORK', '无效地址');
  const path = m[2] || '/';
  configuredHost();
  loadSavedHost();
  let h = activeHost || configuredHost();
  if (hostBadUntil[h] && Date.now() < hostBadUntil[h]) {
    const fresh = HOSTS.filter(x => !(hostBadUntil[x] && Date.now() < hostBadUntil[x]));
    if (fresh.length) h = fresh[0];
  }
  const timeout = Math.max(1000, opts.timeout || REQ_TIMEOUT);
  let res = null, err = null;
  try {
    res = await limitedRequest(() => host.http.request({
      method: 'GET', url: 'https://' + h + path,
      headers: headers(referer ? { Referer: referer } : null),
      timeout,
    }), 3000);
  } catch (e) { err = e; }
  if (err) {
    const msg = (err && err.message) ? err.message : String(err);
    if (/cancel|取消/i.test(msg)) throw host.error('E_NETWORK', '请求已取消');
    hostBadUntil[h] = Date.now() + 120000;
    rotateHostFrom(h);
    pauseAfterFail();
    throw host.error('E_NETWORK', '站点连接失败（' + msg + '）');
  }
  if (res === null) throw host.error('E_NETWORK', '请求队列忙');
  if (res && res.status === 200) {
    failStreak = 0;
    netPausedUntil = 0;
    activeHost = h;
    delete hostBadUntil[h];
    rememberHost(h);
    return String(res.body || '');
  }
  const status = res ? res.status : 0;
  if (!res || status >= 500 || status === 403) {
    hostBadUntil[h] = Date.now() + 120000;
    rotateHostFrom(h);
    pauseAfterFail();
  }
  throw host.error('E_HTTP', '站点返回 HTTP ' + (status || '无响应'));
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#43;/g, '+').replace(/&amp;/g, '&');
}
function stripTags(s) { return decodeEntities(String(s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(); }

// 封面先由站点 /og/img/ 解密，再经 weserv 图片 CDN 压到 480px JPEG（约 14KB，原图约 90KB 1920px）
const COVER_ORIGIN = 'https://d3himqbk1hw6ua.cloudfront.net';
const IMG_PROXY = 'https://images.weserv.nl/';
function coverProxy(path, width) {
  const src = COVER_ORIGIN + '/og/img/?p=' + encodeURIComponent(path);
  const w = Math.max(80, Math.min(800, Math.floor(width || 480)));
  return IMG_PROXY + '?url=' + encodeURIComponent(src) + '&w=' + w + '&output=jpg&q=' + (w <= 160 ? 72 : 68);
}
function coverUrl(raw, width) {
  let u = decodeEntities(String(raw || '').trim());
  if (!u) return '';
  if (u.indexOf('//') === 0) u = 'https:' + u;
  const og = u.match(/\/og\/img\/\?p=([^&]+)/);
  if (og) {
    let p = og[1];
    try { p = decodeURIComponent(p); } catch (e) { /* keep */ }
    return coverProxy(p, width);
  }
  const up = u.match(/^https?:\/\/[^/]+(\/upload_[^?#]+)/);
  if (up) return coverProxy(up[1], width);
  if (/^https?:\/\//.test(u)) return u;
  return '';
}
function applyCover(item, raw, width) {
  const c = coverUrl(raw, width);
  if (c) {
    item.cover = c;
    item.coverHeaders = { 'User-Agent': UA };
  }
}
function heatNum(s) {
  const m = String(s || '').replace(/,/g, '').trim().match(/^([\d.]+)([wW万亿])?\+?$/);
  if (!m) return 0;
  const mult = m[2] === '亿' ? 1e8 : (m[2] ? 1e4 : 1);
  return Math.round(parseFloat(m[1]) * mult);
}

// 字段按 App 实际读取形态喂：tags[0]=类型、playCount=热度数值、
// remarks 只放集数类文案（本站列表无集数，留空不编），类型绝不给「…」。
// 本站封面以横图为主，orientation 用 landscape。
function finishItem(item, typeName) {
  item.tags = [typeName || '尤物百科'];
  item.orientation = 'landscape';
  return item;
}

// ---- 通用卡片 post-list-item ----
function parseCards(html, typeName) {
  const clean = String(html).replace(/<script[^>]*ld\+json[^>]*>[\s\S]*?<\/script>/gi, '');
  const items = [];
  const seen = {};
  const blocks = clean.split('post-list-item');
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    const idM = b.match(/\/archives\/(\d+)\//);
    if (!idM || seen[idM[1]]) continue;
    const titleM = b.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/);
    const title = titleM ? stripTags(titleM[1]) : '';
    if (!title || BLOCKED.test(title)) continue;
    seen[idM[1]] = 1;
    const item = { id: idM[1], title };
    const pic = b.match(/data-src="(https?:\/\/[^"]+)"/);
    if (pic) applyCover(item, pic[1]);
    const views = b.match(/data-views-count>([^<]+)</);
    if (views) {
      const n = heatNum(stripTags(views[1]));
      if (n) item.playCount = n;
    }
    const cat = b.match(/href="\/category\/[^/]+\/"[^>]*>([^<]+)</);
    const author = b.match(/href="\/author\/(\d+)\/"[\s\S]*?<span[^>]*>([^<]+)<\/span>/);
    if (author && stripTags(author[2])) item.author = stripTags(author[2]);
    items.push(finishItem(item, cat ? stripTags(cat[1]) : typeName));
  }
  return items;
}

// ---- 热搜榜行（无封面，稍后用热门卡片补） ----
function parseHots(html) {
  const clean = String(html).replace(/<script[\s\S]*?<\/script>/gi, '');
  const items = [];
  const seen = {};
  const re = /href="\/archives\/(\d+)\/"[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]*?font-medium">([\d,.]+w\+?)</g;
  let m;
  while ((m = re.exec(clean))) {
    if (seen[m[1]]) continue;
    const title = stripTags(m[2]);
    if (!title || BLOCKED.test(title)) continue;
    seen[m[1]] = 1;
    const item = { id: m[1], title, rank: items.length + 1 };
    const n = heatNum(m[3]);
    if (n) item.playCount = n;
    items.push(finishItem(item, '尤物热搜'));
  }
  return items;
}

function hasNextPage(html, page) {
  const re = /\/page\/(\d+)\//g;
  let m;
  while ((m = re.exec(html))) if (parseInt(m[1], 10) > page) return true;
  return false;
}

// ---- 分类：编辑式首页（group 触发子tab + 横滑行） ----
// 主分组「尤物百科」10 行；「UP主」分组热门 UP主行；「标签」分组常用标签行。
// 全量 UP主走 peopleRank（剧星榜），全量标签走 filterPanel 分批。
const TOP_AUTHORS = [
  ['87', '狗爹和小桃'], ['3', '小小绘'], ['14', '困困狗'], ['600', 'Velevt8800'],
  ['376', '季雨'], ['21', 'Aryminh'], ['300', '九九橙'], ['8', '懒懒猪'],
  ['274', '徐婉'], ['662', '小野整活部'],
];
const TOP_TAGS = ['黑丝', '女仆', '捆绑', '调教', '御姐', '巨乳', '白虎', 'cosplay', '旗袍', '丝袜', '合集', '自慰'];
const CATEGORIES = [
  { id: 'featured', name: '精选推荐', group: '尤物百科', isHome: true, isRank: true },
  { id: 'newest', name: '最近上新', group: '尤物百科' },
  { id: 'twitter', name: '推特', group: '尤物百科' },
  { id: 'onlyfans', name: 'onlyfans', group: '尤物百科' },
  { id: 'tangxin', name: '糖心vlog', group: '尤物百科' },
  { id: 'madou', name: '麻豆女神', group: '尤物百科' },
  { id: 'duanju', name: '尤物短剧', group: '尤物百科' },
  { id: 'hunjian', name: '尤物混剪', group: '尤物百科' },
  { id: 'chigua', name: '尤物吃瓜', group: '尤物百科' },
  { id: 'hots', name: '尤物热搜', group: '尤物百科', isRank: true },
].concat(
  TOP_AUTHORS.map(a => ({ id: 'author:' + a[0], name: a[1], group: 'UP主' })),
  TOP_TAGS.map(t => ({ id: 'tag:' + t, name: t, group: '标签' }))
);

const BOARD = {
  featured: ['/sort/hot/', '尤物热门'],
  newest: ['/sort/today/', '今日更新'],
  twitter: ['/category/twitter/', '推特'],
  onlyfans: ['/category/onlyfans/', 'onlyfans'],
  tangxin: ['/category/tangxin/', '糖心vlog'],
  madou: ['/category/madou/', '麻豆女神'],
  duanju: ['/category/duanju/', '尤物短剧'],
  hunjian: ['/category/hunjian/', '尤物混剪'],
  chigua: ['/category/chigua/', '尤物吃瓜'],
};

let hotCoverCache = null;
async function hotCovers() {
  if (hotCoverCache) return hotCoverCache;
  const map = {};
  try {
    const html = await getText(base() + '/sort/hot/', base() + '/');
    parseCards(html, '尤物热门').forEach(it => { if (it.cover) map[it.id] = it; });
  } catch (e) { /* 补不到封面就留空，不挡榜单 */ }
  hotCoverCache = map;
  return map;
}

async function categoryList(id, page, filters) {
  page = Math.max(1, page || 1);
  if (id === '__filter') {
    const ids = Array.isArray(filters) ? filters : [];
    const tagId = ids.filter(x => String(x).indexOf('tag:') === 0)[0];
    if (!tagId) return categoryList('newest', page);
    let name = String(tagId).slice(4);
    try { name = decodeURIComponent(name); } catch (e) { /* keep */ }
    return categoryList('tag:' + name, page);
  }
  if (id === 'hots') {
    const url = base() + '/hots/' + (page > 1 ? 'page/' + page + '/' : '');
    const html = await getText(url, base() + '/');
    const items = parseHots(html);
    items.forEach((it, i) => { it.rank = (page - 1) * 20 + i + 1; });
    if (page === 1) {
      const map = await hotCovers();
      items.forEach(it => {
        const hit = map[it.id];
        if (hit && hit.cover) { it.cover = hit.cover; it.coverHeaders = hit.coverHeaders; }
      });
    }
    return { items, page, hasMore: hasNextPage(html, page) };
  }
  if (BOARD[id]) {
    const path = BOARD[id][0];
    const url = base() + path + (page > 1 ? 'page/' + page + '/' : '');
    const html = await getText(url, base() + '/');
    const items = parseCards(html, BOARD[id][1]);
    if (id === 'featured') items.forEach((it, i) => { it.rank = (page - 1) * items.length + i + 1; });
    if (id === 'newest' && page === 1) items.forEach(it => { it.isNew = true; });
    return { items, page, hasMore: hasNextPage(html, page) };
  }
  if (id.indexOf('author:') === 0) {
    const aid = id.slice(7);
    if (!/^\d+$/.test(aid)) throw host.error('E_UNSUPPORTED', '未知UP主：' + aid);
    const url = base() + '/author/' + aid + '/' + (page > 1 ? 'page/' + page + '/' : '');
    const html = await getText(url, base() + '/authors/');
    const items = parseCards(html, 'UP主');
    return { items, page, hasMore: hasNextPage(html, page) };
  }
  if (id.indexOf('tag:') === 0) {
    const name = id.slice(4);
    if (!name || BLOCKED.test(name)) throw host.error('E_UNSUPPORTED', '未知标签：' + name);
    const path = '/tag/' + encodeURIComponent(name) + '/';
    const url = base() + path + (page > 1 ? 'page/' + page + '/' : '');
    const html = await getText(url, base() + '/tags/');
    const items = parseCards(html, name);
    return { items, page, hasMore: hasNextPage(html, page) };
  }
  throw host.error('E_UNSUPPORTED', '未知分类：' + id);
}

// ---- 搜索 ----
async function searchList(keyword, page) {
  page = Math.max(1, page || 1);
  const kw = String(keyword || '').trim();
  if (!kw) return { items: [], page, hasMore: false };
  const path = '/posts/search/' + encodeURIComponent(kw) + '/';
  const url = base() + path + (page > 1 ? 'page/' + page + '/' : '');
  const html = await getText(url, base() + '/');
  const items = parseCards(html, '尤物百科');
  return { items, page, hasMore: items.length > 0 && hasNextPage(html, page) };
}

// ---- packer 解包（详情/播放接口） ----
function unpackPacker(src) {
  const m = String(src || '').match(/\}\('([\s\S]*)',(\d+),(\d+),'([\s\S]*)'\.split\('\|'\)/);
  if (!m) return '';
  let payload = m[1];
  const radix = parseInt(m[2], 10);
  const count = parseInt(m[3], 10);
  const keywords = m[4].split('|');
  function enc(n) {
    // packer 原生编码：(n<radix?'':enc(n/radix)) + ((n%radix)>35 ? chr(n%radix+29) : base36)
    const c = n % radix;
    return (n < radix ? '' : enc(Math.floor(n / radix))) + (c > 35 ? String.fromCharCode(c + 29) : c.toString(36));
  }
  const table = {};
  for (let i = count - 1; i >= 0; i--) {
    const k = enc(i);
    table[k] = keywords[i] || k;
  }
  payload = payload.replace(/\\\\/g, '\\').replace(/\\"/g, '"').replace(/\\'/g, "'");
  return payload.replace(/[A-Za-z0-9_]+/g, w => table[w] || w);
}
function extractTokens(html) {
  const tokens = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[1].indexOf('eval(function(p,a,c,k,e,d)') < 0) continue;
    const t = unpackPacker(m[1]).match(/\/api\/player\/([A-Za-z0-9_-]+)\//);
    if (t && tokens.indexOf(t[1]) < 0) tokens.push(t[1]);
  }
  return tokens;
}
function episodeTitles(html) {
  const out = [];
  const re = /id="youwu-player-shell-[0-9a-z]+"/gi;
  let m;
  while ((m = re.exec(html))) {
    const seg = html.slice(Math.max(0, m.index - 4000), m.index);
    let last = '';
    const hre = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
    let hm;
    while ((hm = hre.exec(seg))) last = stripTags(hm[1]);
    out.push(last);
  }
  return out;
}

// ---- 详情 ----
async function detailOf(id) {
  const vid = String(id || '').match(/(\d+)/);
  if (!vid) throw host.error('E_PARSE', '解析不到作品 id');
  const html = await getText(base() + '/archives/' + vid[1] + '/', base() + '/');
  const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const title = titleM ? stripTags(titleM[1]) : '';
  if (!title) throw host.error('E_PARSE', '详情页结构变了，解析不到标题');
  const tokens = extractTokens(html);
  if (!tokens.length) throw host.error('E_UNSUPPORTED', '该作品暂无播放线路（可能已下架或需登录）');
  const out = { title };
  const og = html.match(/property="og:image"[^>]+content="([^"]+)"/) || html.match(/content="([^"]+)"[^>]+property="og:image"/);
  if (og && og[1].indexOf('social-default') < 0) applyCover(out, decodeEntities(og[1]), 720);
  const descM = html.match(/name="description"[^>]+content="([^"]*)"/);
  if (descM) out.desc = stripTags(descM[1]);
  const tags = [];
  const tagRe = /href="\/tag\/([^"/]+)\/"/g;
  let tm;
  while ((tm = tagRe.exec(html)) && tags.length < 10) {
    let t = tm[1];
    try { t = decodeURIComponent(t); } catch (e) { /* keep */ }
    t = stripTags(t);
    if (t && !BLOCKED.test(t) && tags.indexOf(t) < 0) tags.push(t);
  }
  if (tags.length) out.tags = tags;
  // 作者（UP主）：详情页第一个 /author/ 链接，cast 点击进 person 作品页
  const authorM = html.match(/href="\/author\/(\d+)\/"[\s\S]{0,600}?<(?:strong|span)[^>]*>([^<]+)<\/(?:strong|span)>/);
  if (authorM && authorM[1] !== '0' && stripTags(authorM[2])) {
    out.author = stripTags(authorM[2]);
    out.cast = [{ id: authorM[1], name: stripTags(authorM[2]), role: 'UP主' }];
  }
  const epTitles = episodeTitles(html);
  out.episodeCount = tokens.length;
  out.lines = [{
    name: '尤物百科',
    episodes: tokens.map((t, i) => ({
      id: String(i + 1),
      name: tokens.length === 1 ? '正片' : (epTitles[i] && epTitles[i] !== title ? epTitles[i].slice(0, 40) : '第' + (i + 1) + '集'),
    })),
  }];
  return out;
}

// ---- 播放 ----
async function playOf(id, episodeId) {
  const vid = String(id || '').match(/(\d+)/);
  if (!vid) throw host.error('E_PARSE', '解析不到作品 id，源可能变了');
  const ep = Math.max(1, parseInt(episodeId, 10) || 1);
  const pageUrl = base() + '/archives/' + vid[1] + '/';
  const html = await getText(pageUrl, base() + '/', { timeout: 8000, maxHosts: 2 });
  const tokens = extractTokens(html);
  if (!tokens.length) throw host.error('E_UNSUPPORTED', '该作品暂无播放线路（可能已下架或需登录）');
  const token = tokens[Math.min(ep, tokens.length) - 1];
  let unpacked = '';
  let vm = null;
  for (let attempt = 0; attempt < 2 && !vm; attempt++) {
    const ts = Math.floor(Date.now() / 2000) + attempt;
    let resp = null;
    try {
      resp = await getText(base() + '/api/player/' + token + '/' + ts, pageUrl, { timeout: 6000, maxHosts: 1 });
    } catch (e) {
      if (/取消|cancel/i.test(e && e.message || '')) throw e;
      continue;
    }
    unpacked = unpackPacker(resp);
    vm = unpacked.match(/"video"\s*:\s*\{[\s\S]{0,400}?"url"\s*:\s*"([^"]+)"/)
      || unpacked.match(/"(https?:[^"]*?\.m3u8[^"]*)"/)
      || unpacked.match(/"(\/center\/m3u8\/[^"]+)"/);
  }
  if (!vm) {
    if (/login|登录|vip|付费|购买/i.test(unpacked)) {
      throw host.error('E_LOGIN_REQUIRED', '这一集需要官网登录/付费后观看，插件不绕过');
    }
    throw host.error('E_PARSE', '取播放地址失败，源可能变了');
  }
  let url = vm[1].replace(/\\+\//g, '/').replace(/&amp;/g, '&');
  if (url.indexOf('//') === 0) url = 'https:' + url;
  else if (url.charAt(0) === '/') url = base() + url;
  return {
    streams: [{
      name: '默认', url, format: 'hls',
      headers: { Referer: base() + '/', Origin: base(), 'User-Agent': UA },
    }],
  };
}

// ---- UP主全量：peopleRank + person ----
function parseAuthors(html) {
  const out = [];
  const re = /href="\/author\/(\d+)\/"[^>]*>\s*<img[^>]*data-src="([^"]+)"[^>]*>\s*<div[^>]*>\s*<h2[^>]*>([^<]+)<\/h2>\s*<div[^>]*><span[^>]*>(\d+)<\/span><span[^>]*>粉丝<\/span><span[^>]*>(\d+)<\/span>/g;
  let m;
  while ((m = re.exec(html))) {
    const name = stripTags(m[3]);
    if (!name || BLOCKED.test(name)) continue;
    const item = {
      id: m[1], name,
      score: m[4] + ' 粉丝',
      intro: '获赞 ' + m[5],
      subTitles: ['UP主'],
    };
    const avatar = coverUrl(m[2], 120);
    if (avatar) {
      item.avatar = avatar;
      item.avatarHeaders = { Referer: base() + '/', 'User-Agent': UA };
    }
    out.push(item);
  }
  return out;
}
const authorPageCache = {};
let authorTotalCache = null;
async function authorPage(p) {
  if (authorPageCache[p]) return authorPageCache[p];
  const key = 'ap|' + p;
  const fresh = getFresh(key, 10 * 60 * 1000);
  if (fresh) { authorPageCache[p] = fresh; return fresh; }
  const stale = getStale(key);
  const url = base() + '/authors/' + (p > 1 ? 'page/' + p + '/' : '');
  try {
    const html = await getText(url, base() + '/');
    const out = { items: parseAuthors(html), hasNext: hasNextPage(html, p) };
    if (out.items.length) putCache(key, out);
    authorPageCache[p] = out;
    return out;
  } catch (e) {
    if (stale) { authorPageCache[p] = stale; return stale; }
    throw e;
  }
}
async function peopleRankOf(offset, limit) {
  offset = Math.max(0, offset || 0);
  limit = Math.max(1, Math.min(100, limit || 20));
  // 站方每页 UP主数不固定（19/20），按页累积再切片；带总时长预算，
  // 某页失败就返回已拿到的部分，绝不让宿主等到整次调用超时。
  const all = [];
  let page = 1;
  let hasNext = true;
  let loadedAny = false;
  const deadline = Date.now() + 8000;
  while (hasNext && all.length < offset + limit && page <= 30 && Date.now() < deadline) {
    try {
      const r = await authorPage(page);
      r.items.forEach(it => all.push(it));
      loadedAny = true;
      hasNext = r.hasNext && r.items.length > 0;
    } catch (e) { hasNext = false; break; }
    page++;
  }
  const items = all.slice(offset, offset + limit);
  items.forEach((it, i) => { it.rank = offset + i + 1; });
  return {
    items,
    hasMore: loadedAny && (hasNext || all.length > offset + items.length),
    nextOffset: offset + items.length,
  };
}
async function personOf(id) {
  const aid = String(id || '').match(/(\d+)/);
  if (!aid) throw host.error('E_PARSE', '解析不到UP主 id');
  // 只取第一页 15 部：作者页单次响应很重，之前串行拉 4 页会超过宿主 30s 预算
  // 导致「插件执行超时」并触发连续 3 次自动停用；更多作品走分类 author:{id} 翻页。
  const key = 'p|' + aid[1];
  const fresh = getFresh(key, 5 * 60 * 1000);
  if (fresh) return fresh;
  const stale = getStale(key);
  try {
    const first = await getText(base() + '/author/' + aid[1] + '/', base() + '/authors/');
    const nameM = first.match(/<h1[^>]*>([^<]+)发布的热门内容<\/h1>/) || first.match(/<title>([^<|]+)/);
    const name = nameM ? stripTags(nameM[1]) : ('UP主' + aid[1]);
    const works = parseCards(first, 'UP主');
    const out = {
      person: { id: aid[1], name, role: 'UP主', intro: '尤物百科UP主，此处显示最近更新的作品；更多作品可进入该UP主分类页翻页' },
      works,
      total: works.length,
    };
    if (works.length) putCache(key, out);
    return out;
  } catch (e) {
    if (stale) return stale;
    throw e;
  }
}

// ---- 标签全量：filterPanel 分批（每批10页 x 100标签） ----
const tagPageCache = {};
async function tagPage(p) {
  if (tagPageCache[p]) return tagPageCache[p];
  const key = 'tp|' + p;
  const fresh = getFresh(key, 15 * 60 * 1000);
  if (fresh) { tagPageCache[p] = fresh; return fresh; }
  const stale = getStale(key);
  const url = base() + '/tags/' + (p > 1 ? 'page/' + p + '/' : '');
  let html;
  try { html = await getText(url, base() + '/', { timeout: 6000, maxHosts: 1 }); }
  catch (e) {
    if (stale) { tagPageCache[p] = stale; return stale; }
    throw e;
  }
  const tags = [];
  const seen = {};
  const re = /href="\/tag\/([^"/]+)\/"[^>]*>\s*(?:<p>)?([^<]+)(?:<\/p>)?\s*<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    let name = stripTags(m[2]);
    if (!name) { try { name = decodeURIComponent(m[1]); } catch (e) { name = m[1]; } }
    if (!name || name.length > 40 || BLOCKED.test(name) || seen[name]) continue;
    const id = 'tag:' + encodeURIComponent(name);
    if (id.length > 78) continue;
    seen[name] = 1;
    tags.push({ id, name });
  }
  tagPageCache[p] = tags;
  if (tags.length) putCache(key, tags);
  return tags;
}
async function filterPanelOf(genre) {
  const batch = genre === 't1' ? 1 : genre === 't2' ? 2 : 0;
  const rows = [{
    type: 'genre', name: '标签批次', selectType: 'single',
    items: [
      { id: 't0', name: '标签第1批' },
      { id: 't1', name: '标签第2批' },
      { id: 't2', name: '标签第3批' },
    ],
  }];
  const pages = [];
  for (let i = 1; i <= 10; i++) pages.push(batch * 10 + i);
  // 两路并发、总预算 9 秒：避免 10 个 200KB 页面同时进内存触发 E_MEMORY/超时
  const results = new Array(10).fill(null);
  const deadline = Date.now() + 9000;
  let cursor = 0;
  async function worker() {
    while (cursor < pages.length && Date.now() < deadline) {
      const i = cursor++;
      try { results[i] = await tagPage(pages[i]); }
      catch (e) { results[i] = []; }
    }
  }
  await Promise.all([worker(), worker()]);
  results.forEach((tags, i) => {
    if (tags && tags.length) {
      rows.push({ type: 'tag' + i, name: '标签' + (batch * 10 + i + 1), selectType: 'single', items: tags.slice(0, 100) });
    }
  });
  return { rows };
}

function categoryCacheKey(id, page, filters) {
  let f = '';
  try { f = Array.isArray(filters) ? filters.join('|') : String(filters || ''); } catch (e) { f = ''; }
  return 'c|' + id + '|' + page + '|' + f;
}
async function categoryCached(id, page, filters) {
  const pg = Math.max(1, page || 1);
  const key = categoryCacheKey(id, pg, filters);
  const fresh = getFresh(key, LIST_TTL);
  if (fresh) return fresh;
  const stale = getStale(key);
  try {
    const data = await categoryList(id, pg, filters);
    if (data && Array.isArray(data.items) && data.items.length) putCache(key, { items: data.items, page: data.page || pg, hasMore: !!data.hasMore });
    return data;
  } catch (e) {
    if (stale) return stale;
    return { items: [], page: pg, hasMore: false };
  }
}
async function searchCached(keyword, page) {
  const pg = Math.max(1, page || 1);
  const kw = String(keyword || '').trim();
  if (!kw) return { items: [], page: pg, hasMore: false };
  const key = 's|' + kw + '|' + pg;
  const fresh = getFresh(key, LIST_TTL);
  if (fresh) return fresh;
  const stale = getStale(key);
  try {
    const data = await searchList(kw, pg);
    if (data && Array.isArray(data.items) && data.items.length) putCache(key, data);
    return data;
  } catch (e) {
    if (stale) return stale;
    return { items: [], page: pg, hasMore: false };
  }
}
async function detailCached(id) {
  const key = 'd|' + String(id || '');
  const fresh = getFresh(key, 3 * 60 * 1000);
  if (fresh) return fresh;
  const stale = getStale(key);
  try {
    const data = await detailOf(id);
    if (data && data.title) putCache(key, data);
    return data;
  } catch (e) {
    if (stale) return stale;
    throw e;
  }
}

export default {
  async home() {
    // 首页失败时仍返回分类入口，避免启动阶段连续失败把插件自动停用
    try {
      const first = await categoryCached('featured', 1);
      return { categories: CATEGORIES, items: (first && first.items) || [] };
    } catch (e) {
      return { categories: CATEGORIES, items: [] };
    }
  },
  async category({ id, page, filters }) {
    try { return await categoryCached(id, page, filters); }
    catch (e) { return { items: [], page: Math.max(1, page || 1), hasMore: false }; }
  },
  async search({ keyword, page }) {
    try { return await searchCached(keyword, page); }
    catch (e) { return { items: [], page: Math.max(1, page || 1), hasMore: false }; }
  },
  async detail({ id }) {
    return detailCached(id);
  },
  async play({ id, episodeId }) {
    return playOf(id, episodeId);
  },
  async peopleRank({ offset, limit }) {
    try { return await peopleRankOf(offset, limit); }
    catch (e) { return { items: [], hasMore: false, nextOffset: Math.max(0, offset || 0) }; }
  },
  async person({ id }) {
    try { return await personOf(id); }
    catch (e) {
      const aid = String(id || '').replace(/\D/g, '') || '0';
      return { person: { id: aid, name: 'UP主' + aid, role: 'UP主', intro: '作者页暂时无法连接，稍后再试' }, works: [], total: 0 };
    }
  },
  async filterPanel({ genre }) {
    try { return await filterPanelOf(genre); }
    catch (e) {
      return { rows: [{ type: 'genre', name: '标签批次', selectType: 'single', items: [
        { id: 't0', name: '标签第1批' }, { id: 't1', name: '标签第2批' }, { id: 't2', name: '标签第3批' },
      ] }] };
    }
  },
};
