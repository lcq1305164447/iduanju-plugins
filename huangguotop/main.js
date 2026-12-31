// 黄果短剧榜（huangguotop.com）i短剧 idj1 插件
// 站点结构（2026-12-30 实测）：
//   导航：首页 / AI短剧 /ai-duanju/ / AI漫剧 /ai-manju/ / 专题 /topics/ /
//     黄果社区 /community/（帖子，非视频，未接）/ 黄果榜单 /rank/ /
//     原创投票 /vote/（投票页，未接）/ 最新地址 /go-home/（取备用域名）
//   列表 SSR 卡片 cdw（24/页，分页 /{path}/{page}/）：封面 data-src、
//     评分 data-card-score、集数 span.ep、标签 tg 链接；最近上新 /newest/
//   榜单 /rank/：前 3 名大卡 + ol 排名行（rn 名次、v 热度），共 54 部，无分页
//   专题 12 个 /topic/{slug}/（18/页）：插件接 11 个，
//     校园青春专辑按未成年指向口径排除，不做分类
//   搜索：/search/{kw}/、/search/{kw}/{page}/（sr 行；无命中共0部，
//     页内推荐卡片需相关性过滤）
//   详情：/detail/{id}/，选集 data-episode 全列，简介 d-syn，标签 /tag/
//   播放：POST /api/videos/{id}/episodes/{ep}/playback（同黄果/91 后端）
//     -> streams.main HLS（*.bustvg.cn），分片 *.efzstic.cn，
//     需 x-cdn-auth / x-cdn-app 头；付费/登录只报告不绕过
//   封面：pic.efzstic.cn AES-128-CBC 加密原图（实测 900x1600 高清，
//     轮播直接用原图），coverTransform 声明解密 + Referer
//   备用域名（/go-home/ 发布，逐个实测完整站，设置里可切换）：
//     huangguotop.com（默认）/ hgw3q.lnkeolkndzz.cc / lzrt.lnkeolkndzz.cc /
//     xuza.lnkeolkndzz.cc；sihuangguo.com 与 github/gitlab/pages 只是中转/
//     发布页，不是完整站，未放进设置。

const HOSTS = [
  'huangguotop.com',
  'hgw3q.lnkeolkndzz.cc',
  'lzrt.lnkeolkndzz.cc',
  'xuza.lnkeolkndzz.cc',
];
const UA = 'Mozilla/5.0 (Linux; Android 14; vivo V2244A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const COVER_TRANSFORM = { type: 'aes', mode: 'cbc', key: 'f5d965df75336270', iv: '97b60394abc2fbe1' };

function siteHost() {
  let h = '';
  try { h = (host.settings && host.settings.host) || ''; } catch (e) { h = ''; }
  h = String(h).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return HOSTS.indexOf(h) >= 0 ? h : HOSTS[0];
}
function base() { return 'https://' + siteHost(); }
function headers(extra) {
  const h = { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: base() + '/' };
  if (extra) for (const k in extra) h[k] = extra[k];
  return h;
}
async function getText(url, referer) {
  const res = await host.http.request({
    method: 'GET', url,
    headers: headers(referer ? { Referer: referer } : null),
    timeout: 20000,
  });
  if (!res || res.status !== 200) {
    throw host.error('E_HTTP', '站点返回 HTTP ' + (res ? res.status : '无响应') + '，稍后再试或在插件设置里换备用域名');
  }
  return String(res.body || '');
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#43;/g, '+').replace(/&amp;/g, '&');
}
function stripTags(s) { return decodeEntities(String(s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(); }

function applyEps(item, flag) {
  const n = String(flag || '').match(/(\d+)\s*集/);
  if (n) {
    item.episodeCount = parseInt(n[1], 10);
    item.remarks = (/^全/.test(String(flag).trim()) ? '全' : '更新至') + n[1] + '集';
  } else if (/单片/.test(flag || '')) {
    item.episodeCount = 1;
    item.remarks = '全1集';
  }
}
function applyCover(item, block) {
  const cover = block.match(/data-src="(https?:\/\/pic\.efzstic\.cn[^"]+)"/);
  if (cover) {
    item.cover = decodeEntities(cover[1]);
    item.coverHeaders = { Referer: base() + '/' };
    item.coverTransform = COVER_TRANSFORM;
  }
}
function heatNum(s) {
  const m = String(s || '').trim().match(/^([\d.]+)(万|亿)?$/);
  if (!m) return 0;
  return Math.round(parseFloat(m[1]) * (m[2] === '亿' ? 1e8 : m[2] === '万' ? 1e4 : 1));
}

// 字段按 App 实际读取形态喂：tags[0]=类型、tags[1]=★评分、
// playCount=热度数值、remarks 只放「更新至N集/全N集」，类型绝不给「…」。
function finishItem(item, typeName, score) {
  const tags = [typeName || 'AI短剧'];
  if (score) tags.push('★' + score);
  item.tags = tags;
  item.orientation = 'portrait';
  return item;
}

// ---- 通用卡片（AI短剧/AI漫剧/最近上新/榜单前3大卡） ----
function parseCards(html, typeName) {
  const items = [];
  const seen = {};
  const blocks = String(html).split('class="cdw');
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    const idM = b.match(/data-video-id="(\d+)"/);
    if (!idM || seen[idM[1]]) continue;
    const titleM = b.match(/<h3[^>]*>([\s\S]*?)<\/h3>/);
    const title = titleM ? stripTags(titleM[1]) : '';
    if (!title) continue;
    seen[idM[1]] = 1;
    const item = { id: idM[1], title };
    applyCover(item, b);
    const score = b.match(/data-card-score>([\d.]+)</);
    const ep = b.match(/class="ep">([^<]+)</);
    if (ep) applyEps(item, stripTags(ep[1]));
    items.push(finishItem(item, typeName, score && score[1]));
  }
  return items;
}

// ---- 榜单行（名次/热度） ----
function parseRank(html) {
  const items = parseCards(html, 'AI短剧');
  items.forEach((it, i) => { it.rank = i + 1; });
  const seen = {};
  items.forEach(it => { seen[it.id] = 1; });
  const rows = String(html).split('data-rank-row');
  for (let i = 1; i < rows.length; i++) {
    const b = rows[i];
    const idM = b.match(/data-video-id="(\d+)"/);
    if (!idM || seen[idM[1]]) continue;
    const titleM = b.match(/<h3><a href="\/detail\/\d+\/">([\s\S]*?)<\/a><\/h3>/);
    const title = titleM ? stripTags(titleM[1]) : '';
    if (!title) continue;
    seen[idM[1]] = 1;
    const item = { id: idM[1], title };
    applyCover(item, b);
    const rn = b.match(/class="rn[^"]*">(\d+)</);
    item.rank = rn ? parseInt(rn[1], 10) : items.length + 1;
    const meta = b.match(/<p>([^<]+)<\/p>/);
    let typeName = 'AI短剧';
    let score = '';
    if (meta) {
      const t = stripTags(meta[1]);
      const tm = t.match(/^(AI短剧|AI漫剧)/);
      if (tm) typeName = tm[1];
      applyEps(item, t);
      const sm = t.match(/([\d.]+)分/);
      if (sm) score = sm[1];
    }
    const heat = b.match(/class="v"><b>([^<]+)<\/b>/);
    if (heat) {
      const n = heatNum(stripTags(heat[1]));
      if (n) item.playCount = n;
    }
    items.push(finishItem(item, typeName, score));
  }
  items.sort((a, b) => a.rank - b.rank);
  return items;
}

// ---- 专题卡片 ----
function parseTopicCards(html, typeName) {
  const items = [];
  const seen = {};
  const blocks = String(html).split('class="hg-topics-drama"');
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    const idM = b.match(/data-video-id="(\d+)"/);
    if (!idM || seen[idM[1]]) continue;
    const titleM = b.match(/hg-topics-drama-title">([\s\S]*?)<\/h3>/);
    const title = titleM ? stripTags(titleM[1]) : '';
    if (!title) continue;
    seen[idM[1]] = 1;
    const item = { id: idM[1], title };
    applyCover(item, b);
    const score = b.match(/hg-topics-score"[^>]*>([\d.]+)</);
    const ep = b.match(/hg-topics-episodes">([^<]+)</);
    if (ep) applyEps(item, stripTags(ep[1]));
    items.push(finishItem(item, typeName, score && score[1]));
  }
  return items;
}

function maxPage(html, path) {
  const re = new RegExp(path.replace(/\//g, '\\/') + '(\\d+)\\/', 'g');
  let max = 1;
  let m;
  while ((m = re.exec(html))) max = Math.max(max, parseInt(m[1], 10));
  return max;
}

// ---- 分类：编辑式首页（group 触发轮播 + 横滑行） ----
// 精选推荐=黄果榜单前列（前 5 做轮播，封面 900x1600 原图），
// 最近上新=/newest/，其后 AI短剧/AI漫剧/黄果榜单 + 11 个专题。
// 校园青春专辑排除（未成年指向口径）；社区/投票非视频不接。
const GROUP = '黄果短剧榜';
const TOPICS = [
  ['family-ethics', '家庭秘事'],
  ['top-rated', '高分必看'],
  ['apocalypse-survival', '末世求生'],
  ['xianxia-romance', '仙侠奇缘'],
  ['rural-stories', '乡野风月'],
  ['ancienttime-travel', '古风穿越'],
  ['boys-love', '纯爱男同'],
  ['girls-love', '百合女同'],
  ['isekai-harem', '异界后宫'],
  ['paranormal-mystery', '灵异诡事'],
  ['western-drama', '欧美精选'],
];
const CATEGORIES = [
  { id: 'featured', name: '精选推荐', group: GROUP, isHome: true, isRank: true },
  { id: 'newest', name: '最近上新', group: GROUP },
  { id: 'ai-duanju', name: 'AI短剧', group: GROUP },
  { id: 'ai-manju', name: 'AI漫剧', group: GROUP },
  { id: 'rank', name: '黄果榜单', group: GROUP, isRank: true },
].concat(TOPICS.map(t => ({ id: 'topic:' + t[0], name: t[1], group: GROUP })));

const BOARD = {
  'ai-duanju': ['/ai-duanju/', 'AI短剧'],
  'ai-manju': ['/ai-manju/', 'AI漫剧'],
  newest: ['/newest/', 'AI短剧'],
};

async function categoryList(id, page) {
  page = Math.max(1, page || 1);
  if (id === 'featured') id = 'rank';
  if (id === 'rank') {
    if (page > 1) return { items: [], page, hasMore: false };
    const html = await getText(base() + '/rank/', base() + '/');
    return { items: parseRank(html), page, hasMore: false };
  }
  if (BOARD[id]) {
    const path = BOARD[id][0];
    const url = base() + path + (page > 1 ? page + '/' : '');
    const html = await getText(url, base() + path);
    const items = parseCards(html, BOARD[id][1]);
    return { items, page, hasMore: page < maxPage(html, path) };
  }
  if (id.indexOf('topic:') === 0) {
    const slug = id.slice(6);
    const found = TOPICS.filter(t => t[0] === slug)[0];
    if (!found) throw host.error('E_UNSUPPORTED', '未知专题：' + slug);
    const path = '/topic/' + slug + '/';
    const url = base() + path + (page > 1 ? page + '/' : '');
    const html = await getText(url, base() + '/topics/');
    const items = parseTopicCards(html, found[1]);
    return { items, page, hasMore: page < maxPage(html, path) };
  }
  throw host.error('E_UNSUPPORTED', '未知分类：' + id);
}

// ---- 搜索 ----
async function searchList(keyword, page) {
  page = Math.max(1, page || 1);
  const kw = String(keyword || '').trim();
  if (!kw) return { items: [], page, hasMore: false };
  const enc = encodeURIComponent(kw);
  const path = '/search/' + enc + '/';
  const url = base() + path + (page > 1 ? page + '/' : '');
  const html = await getText(url, base() + '/search/');
  const totalM = html.match(/共\s*(\d+)\s*部/);
  const total = totalM ? parseInt(totalM[1], 10) : 0;
  if (!total) return { items: [], page, hasMore: false };
  const items = [];
  const seen = {};
  const rows = html.split('class="sr"');
  for (let i = 1; i < rows.length; i++) {
    const b = rows[i];
    const idM = b.match(/data-video-id="(\d+)"/);
    if (!idM || seen[idM[1]]) continue;
    const titleM = b.match(/<h2><a href="\/detail\/\d+\/">([\s\S]*?)<\/a><\/h2>/);
    const title = titleM ? stripTags(titleM[1]) : '';
    if (!title) continue;
    seen[idM[1]] = 1;
    const item = { id: idM[1], title };
    applyCover(item, b);
    const score = b.match(/data-card-score>([\d.]+)</);
    const meta = b.match(/class="sr-m">([\s\S]*?)<\/p>/);
    let typeName = 'AI短剧';
    if (meta) {
      const t = stripTags(meta[1]);
      const tm = t.match(/(AI短剧|AI漫剧)/);
      if (tm) typeName = tm[1];
      applyEps(item, t);
    }
    items.push(finishItem(item, typeName, score && score[1]));
  }
  return { items, page, hasMore: page < maxPage(html, path) };
}

// ---- 详情 ----
async function detailOf(id) {
  const vid = String(id || '').match(/(\d+)/);
  if (!vid) throw host.error('E_PARSE', '解析不到作品 id');
  const html = await getText(base() + '/detail/' + vid[1] + '/', base() + '/');
  const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const title = titleM ? stripTags(titleM[1]) : '';
  if (!title) throw host.error('E_PARSE', '详情页结构变了，解析不到标题');
  const out = { title };
  applyCover(out, html);
  const descM = html.match(/id="detail-synopsis"[^>]*>([\s\S]*?)<\/p>/);
  if (descM) out.desc = stripTags(descM[1]);
  const tags = [];
  const tagRe = /href="\/tag\/[a-z-]+\/">([^<]+)<\/a>/g;
  let tm;
  while ((tm = tagRe.exec(html)) && tags.length < 8) {
    const t = stripTags(tm[1]);
    if (t && tags.indexOf(t) < 0) tags.push(t);
  }
  if (tags.length) out.tags = tags;
  const epSet = {};
  const epRe = /data-episode="(\d+)"/g;
  let em;
  while ((em = epRe.exec(html))) epSet[parseInt(em[1], 10)] = 1;
  let eps = Object.keys(epSet).map(Number).sort((a, b) => a - b);
  if (!eps.length) {
    const totalM = html.match(/更新至(?:第)?\s*(\d+)\s*集/) || html.match(/全\s*(\d+)\s*集/);
    const total = totalM ? parseInt(totalM[1], 10) : 1;
    eps = [];
    for (let i = 1; i <= total; i++) eps.push(i);
  }
  out.episodeCount = eps.length;
  out.lines = [{
    name: '黄果短剧榜',
    episodes: eps.map(n => ({ id: String(n), name: '第' + n + '集' })),
  }];
  return out;
}

// ---- 播放 ----
async function playOf(id, episodeId) {
  const vid = String(id || '').match(/(\d+)/);
  if (!vid) throw host.error('E_PARSE', '解析不到作品 id，源可能变了');
  const ep = parseInt(episodeId, 10) || 1;
  const pageUrl = base() + '/play/' + vid[1] + '/' + (ep > 1 ? ep + '/' : '');
  const res = await host.http.request({
    method: 'POST',
    url: base() + '/api/videos/' + vid[1] + '/episodes/' + ep + '/playback',
    headers: headers({ Origin: base(), Referer: pageUrl, 'Content-Type': 'application/json' }),
    body: '{}', bodyType: 'text', responseType: 'json', timeout: 20000,
  });
  let data = res && res.body;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
  const streams = data && data.data && data.data.streams;
  if (!res || res.status !== 200 || !data || data.status !== 1 || !streams || !streams.main) {
    const msg = (data && data.msg) || ('HTTP ' + (res ? res.status : '无响应'));
    if (res && (res.status === 401 || res.status === 403)) {
      throw host.error('E_LOGIN_REQUIRED', '这一集需要官网登录/付费后观看（' + msg + '），插件不绕过');
    }
    throw host.error('E_HTTP', '取播放地址失败：' + msg);
  }
  const cdn = data.data.cdn || {};
  const streamHeaders = { Referer: base() + '/', 'User-Agent': UA };
  if (cdn.authValue) streamHeaders[cdn.authKey || 'x-cdn-auth'] = cdn.authValue;
  if (cdn.app) streamHeaders['x-cdn-app'] = String(cdn.app);
  const out = [{ name: '默认', url: streams.main, format: 'hls', headers: streamHeaders }];
  if (streams.hevc) out.push({ name: 'HEVC', url: streams.hevc, format: 'hls', headers: streamHeaders });
  return { streams: out };
}

export default {
  async home() {
    const first = await categoryList('featured', 1);
    return { categories: CATEGORIES, items: first.items };
  },
  async category({ id, page }) {
    return categoryList(id, page);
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
