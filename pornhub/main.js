/**
 * Pornhub（idj1 · type: "video" · adult: true）
 *
 * 原理：站点没有公开的完整 API，插件直接解析桌面版网页。
 *   列表页（/video、/video/search）：li.pcVideoListItem 卡片里有
 *     viewkey（详情链接）、标题、封面（phncdn）、时长与观看数。
 *   详情/播放页（/view_video.php?viewkey=...）：页面脚本的
 *     flashvars 里埋着 mediaDefinitions 数组，每项带 format / quality /
 *     videoUrl；其中 .m3u8 / .mp4 是可直接播放的 CDN 地址，
 *     /video/get_media 项需要再请求一次才返回 JSON 形式的地址列表。
 * 播放地址带签名会过期，所以 play() 每次现抓现用，不缓存地址。
 */

const BASE = 'https://www.pornhub.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  'Referer': BASE + '/',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  // 成人插件在 App 内已需开启成人内容并通过验证；带上站点自己的
  // 年龄提示确认 Cookie，避免每次都拿到提示拦截页。
  'Cookie': 'age_verified=1; accessAgeDisclaimerPH=1; accessAgeDisclaimerUK=1; accessPH=1',
};
// phncdn 封面有防盗链：不带 Referer 时大部分请求会被拒（只偶尔有缓存图能显示），
// 必须通过 coverHeaders 让 App 的图片加载器带上站点 Referer。
const COVER_HEADERS = {
  Referer: BASE + '/',
  'User-Agent': UA,
  Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
};

// 分类 id -> 站点路径（不含 page 参数）。o=排序，c=分类编号。
const CATEGORIES = [
  { id: 'featured', name: '精选', path: '/video', isHome: true },
  { id: 'hot', name: '热门', path: '/video?o=ht' },
  { id: 'new', name: '最新', path: '/video?o=cm' },
  { id: 'mostviewed', name: '最多观看', path: '/video?o=mv' },
  { id: 'toprated', name: '高分', path: '/video?o=tr' },
  { id: 'longest', name: '最长', path: '/video?o=lg' },
  { id: 'asian', name: '亚洲', path: '/video?c=1' },
  { id: 'chinese', name: '中文', path: '/language/chinese' },
  { id: 'cosplay', name: 'Cosplay', path: '/video?c=241' },
  { id: 'amateur', name: '业余', path: '/video?c=3' },
  { id: 'animated', name: '动画', path: '/video?c=86' },
  { id: 'anal', name: 'Anal', path: '/video?c=35' },
  { id: 'bigtits', name: 'Big Tits', path: '/video?c=8' },
  { id: 'bdsm', name: 'BDSM', path: '/video?c=10' },
  { id: 'blonde', name: 'Blonde', path: '/video?c=9' },
];

function categoryPath(id) {
  for (let i = 0; i < CATEGORIES.length; i++) {
    if (CATEGORIES[i].id === id) return CATEGORIES[i].path;
  }
  return '';
}

function withPage(path, pageNo) {
  if (pageNo <= 1) return path;
  return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'page=' + pageNo;
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function clean(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function attr(tag, name) {
  if (!tag) return '';
  const re = new RegExp(name + '\\s*=\\s*"([^"]*)"', 'i');
  const m = re.exec(tag);
  if (m) return decodeEntities(m[1]);
  const re2 = new RegExp(name + "\\s*=\\s*'([^']*)'", 'i');
  const m2 = re2.exec(tag);
  return m2 ? decodeEntities(m2[1]) : '';
}

function absUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function hostOf(u) {
  const m = /^https?:\/\/([^/:]+)/i.exec(String(u || ''));
  return m ? m[1].toLowerCase() : '';
}

// 播放/封面地址必须落在 manifest 声明的媒体域名内，否则 App 会拦。
function mediaAllowed(u) {
  const h = hostOf(u);
  return /(^|\.)phncdn\.com$/.test(h) || /(^|\.)pornhub\.com$/.test(h);
}

async function getPage(pathOrUrl) {
  const url = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : BASE + pathOrUrl;
  const res = await host.http.get(url, {
    responseType: 'text',
    timeout: 20000,
    headers: HEADERS,
    cloudflare: 'auto',
  });
  const body = res && res.body ? String(res.body) : '';
  if (!res || res.status !== 200 || !body) {
    const status = res ? res.status : 0;
    if (status === 403 || status === 429) {
      throw host.error('E_RATE_LIMIT', '站点拒绝了请求（HTTP ' + status + '），可能是地区限制或触发了反爬，稍后再试或换网络出口');
    }
    if (status === 404) throw host.error('E_NOT_FOUND', '页面不存在（HTTP 404），视频可能已下架');
    throw host.error('E_HTTP', '站点返回 HTTP ' + status);
  }
  checkBlocked(body);
  return body;
}

// 把拦截页翻译成人话，避免解析出空列表被误判为「没有内容」。
function checkBlocked(html) {
  const hasContent = html.indexOf('pcVideoListItem') >= 0 || html.indexOf('mediaDefinitions') >= 0;
  if (hasContent) return;
  if (/just a moment|attention required|cf-challenge|cloudflare/i.test(html)) {
    throw host.error('E_CF_REQUIRED', '站点触发了 Cloudflare 验证，请按 App 提示完成验证后重试');
  }
  if (/age verification|verify your age|confirm your age|age-verification/i.test(html)) {
    throw host.error('E_GEO', '当前地区要求完成年龄验证才能访问该站，插件内无法完成');
  }
  if (/not available in your (country|region)|blocked in your/i.test(html)) {
    throw host.error('E_GEO', '该站在当前地区不可用');
  }
}

let coverDiag = null;
let coverDiagDone = false;
/** 解析列表页卡片：每张卡是一个 li.pcVideoListItem。 */
function parseList(html) {
  const items = [];
  const seen = {};
  const chunks = String(html || '').split('pcVideoListItem');
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i].slice(0, 6000);
    const keyMatch = /view_video\.php\?viewkey=([A-Za-z0-9]+)/.exec(chunk);
    if (!keyMatch) continue; // 广告卡/频道卡没有 viewkey，跳过
    const viewkey = keyMatch[1];
    if (seen[viewkey]) continue;

    const imgTagMatch = /<img[^>]*>/i.exec(chunk);
    const imgTag = imgTagMatch ? imgTagMatch[0] : '';

    let title = '';
    const titleBlock = /class="[^"]*\btitle\b[^"]*"[\s\S]{0,400}?<a[^>]*>([\s\S]*?)<\/a>/i.exec(chunk);
    if (titleBlock) title = clean(titleBlock[1]);
    if (!title) {
      const linkTag = /<a[^>]*view_video\.php\?viewkey=[^>]*>/i.exec(chunk);
      if (linkTag) title = clean(attr(linkTag[0], 'title'));
    }
    if (!title) title = clean(attr(imgTag, 'alt') || attr(imgTag, 'data-title'));
    if (!title) continue;

    const coverCandidates = [
      attr(imgTag, 'src'),
      attr(imgTag, 'data-thumb_url'),
      attr(imgTag, 'data-mediumthumb'),
      attr(imgTag, 'data-src'),
    ];
    let cover = '';
    for (let c = 0; c < coverCandidates.length; c++) {
      const candidate = absUrl(coverCandidates[c]);
      // 新版海报走 pix-cdn77.phncdn.com 的 /plain/ 地址，没有图片扩展名，不能按扩展名过滤。
      if (candidate && mediaAllowed(candidate) && !/blank|placeholder/i.test(candidate)) {
        cover = candidate;
        break;
      }
    }

    const durationMatch = /class="[^"]*\bduration\b[^"]*"[^>]*>\s*([0-9]+(?::[0-9]{2})+)\s*</i.exec(chunk);
    const viewsMatch = /class="[^"]*\bviews\b[^"]*"[\s\S]{0,120}?<var[^>]*>([^<]+)<\/var>/i.exec(chunk);
    const remarksParts = [];
    if (durationMatch) remarksParts.push(durationMatch[1]);
    if (viewsMatch) remarksParts.push(clean(viewsMatch[1]) + ' 次观看');

    if (!coverDiag) coverDiag = [];
    if (coverDiag.length < 6) {
      coverDiag.push('src=' + (coverCandidates[0] || '-') + ' thumb=' + (coverCandidates[1] || '-') + ' chosen=' + (cover || '-'));
    }
    seen[viewkey] = 1;
    const item = { id: viewkey, title: title, remarks: remarksParts.join(' · ') };
    if (cover) {
      item.cover = cover;
      item.coverHeaders = COVER_HEADERS;
    }
    items.push(item);
  }
  return items;
}

function listResult(html, pageNo) {
  const items = parseList(html);
  if (!items.length && pageNo <= 1) {
    if (/no videos found|no results|未找到|没有找到/i.test(html)) {
      return { items: [], page: pageNo, hasMore: false };
    }
    throw host.error('E_PARSE', '没有解析到视频列表，站点页面结构可能已变化（源可能失效）');
  }
  // 列表页一页通常 30+ 条；明显少于一页时认为没有下一页。
  return { items: items, page: pageNo, hasMore: items.length >= 24 };
}

function metaContent(html, property) {
  const re = new RegExp('<meta[^>]+property="' + property + '"[^>]*>', 'i');
  const m = re.exec(html);
  if (m) return clean(attr(m[0], 'content'));
  const re2 = new RegExp('<meta[^>]+content="([^"]*)"[^>]+property="' + property + '"', 'i');
  const m2 = re2.exec(html);
  return m2 ? clean(m2[1]) : '';
}

function videoPageUrl(viewkey) {
  return BASE + '/view_video.php?viewkey=' + encodeURIComponent(viewkey);
}

function checkVideoPage(html) {
  if (/this video has been removed|video has been flagged|video is unavailable|video not found/i.test(html)) {
    throw host.error('E_NOT_FOUND', '该视频已被删除或不可用');
  }
  if (/private video/i.test(html) && html.indexOf('mediaDefinitions') < 0) {
    throw host.error('E_LOGIN_REQUIRED', '该视频是私密视频，插件无法播放');
  }
}

/**
 * 从 flashvars 里抠 mediaDefinitions 数组。
 * 用括号配平切出 JSON 再解析，避免正则被嵌套结构截断。
 */
function extractMediaDefinitions(html) {
  const at = html.indexOf('"mediaDefinitions"');
  if (at < 0) return null;
  const start = html.indexOf('[', at);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(html.slice(start, i + 1));
          return Array.isArray(parsed) ? parsed : null;
        } catch (e) {
          return null;
        }
      }
    }
  }
  return null;
}

// 兜底：直接正则收集页面里所有 videoUrl。
function extractVideoUrls(html) {
  const out = [];
  const re = /"videoUrl"\s*:\s*"((?:\\.|[^"\\])*)"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    let url = m[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    try { url = JSON.parse('"' + m[1] + '"'); } catch (e) { /* 用上面的手工还原 */ }
    out.push({ videoUrl: url });
  }
  return out;
}

function qualityOf(entry) {
  const raw = entry.height != null ? entry.height : entry.quality;
  if (Array.isArray(raw)) {
    let best = 0;
    for (let i = 0; i < raw.length; i++) best = Math.max(best, parseInt(raw[i], 10) || 0);
    return best;
  }
  return parseInt(raw, 10) || 0;
}

function streamFrom(entry, referer) {
  const url = absUrl(entry && entry.videoUrl ? String(entry.videoUrl) : '');
  if (!url || !mediaAllowed(url)) return null;
  let format = '';
  if (/\.m3u8(?:[?#]|$)/i.test(url)) format = 'hls';
  else if (/\.mp4(?:[?#]|$)/i.test(url)) format = 'mp4';
  else if (entry.format === 'hls' || entry.format === 'mp4') format = entry.format;
  else return null;
  const q = qualityOf(entry);
  return {
    name: (q > 0 ? q + 'P' : '自动') + (format === 'hls' ? ' · HLS' : ' · MP4'),
    url: url,
    format: format,
    headers: { Referer: referer, 'User-Agent': UA },
    _q: q,
  };
}

// /video/get_media 项返回 JSON 数组，结构与 mediaDefinitions 相同。
async function resolveGetMedia(url, referer) {
  try {
    const res = await host.http.get(url, {
      responseType: 'text',
      timeout: 15000,
      headers: { 'User-Agent': UA, Referer: referer, Cookie: HEADERS.Cookie },
      cloudflare: 'auto',
    });
    if (!res || res.status !== 200 || !res.body) return [];
    const body = String(res.body).trim();
    if (body.charAt(0) === '[' || body.charAt(0) === '{') {
      const parsed = JSON.parse(body);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.mediaDefinitions)) return parsed.mediaDefinitions;
      return [];
    }
    return extractVideoUrls(body);
  } catch (e) {
    if (host.log) host.log('get_media 解析失败: ' + (e && e.message ? e.message : e));
    return [];
  }
}

async function collectStreams(html, viewkey) {
  const referer = videoPageUrl(viewkey);
  let entries = extractMediaDefinitions(html);
  if (!entries || !entries.length) entries = extractVideoUrls(html);

  const streams = [];
  const seen = {};
  const push = function (entry) {
    const s = streamFrom(entry, referer);
    if (!s || seen[s.url]) return;
    seen[s.url] = 1;
    streams.push(s);
  };

  const getMediaUrls = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] || {};
    const url = String(entry.videoUrl || '');
    if (url.indexOf('/video/get_media') >= 0) getMediaUrls.push(absUrl(url));
    else push(entry);
  }
  for (let i = 0; i < getMediaUrls.length; i++) {
    const more = await resolveGetMedia(getMediaUrls[i], referer);
    for (let j = 0; j < more.length; j++) push(more[j]);
  }

  // HLS 优先（自适应、起播稳），同格式内清晰度从高到低。
  streams.sort(function (a, b) {
    if (a.format !== b.format) return a.format === 'hls' ? -1 : 1;
    return b._q - a._q;
  });
  for (let i = 0; i < streams.length; i++) delete streams[i]._q;
  return streams;
}

export default {
  async home() {
    const categories = CATEGORIES.map(function (c) {
      const out = { id: c.id, name: c.name };
      if (c.isHome) out.isHome = true;
      return out;
    });
    try {
      const html = await getPage('/video');
      const items = parseList(html).slice(0, 60);
      if (!coverDiagDone && host.log) {
        coverDiagDone = true;
        (coverDiag || []).forEach(function (line) { host.log('ph-cover ' + line); });
        for (let i = 0; i < Math.min(3, items.length); i++) {
          if (!items[i].cover) continue;
          try {
            const r = await host.http.get(items[i].cover, { responseType: 'text', timeout: 8000, headers: COVER_HEADERS });
            host.log('ph-cover fetch' + i + ' status=' + (r && r.status) + ' len=' + (r && typeof r.body === 'string' ? r.body.length : -1));
          } catch (e2) {
            host.log('ph-cover fetch' + i + ' error ' + String((e2 && e2.code) || e2));
          }
        }
      }
      return { categories: categories, items: items };
    } catch (e) {
      // 首页列表拉不到时仍给出分类，让用户进分类页重试并看到具体错误。
      if (host.log) host.log('home 列表失败: ' + (e && e.message ? e.message : e));
      return { categories: categories, items: [] };
    }
  },

  async category(arg) {
    const id = String((arg && arg.id) || 'featured');
    const pageNo = Math.max(1, parseInt(arg && arg.page, 10) || 1);
    const path = categoryPath(id);
    if (!path) throw host.error('E_PARSE', '未知分类: ' + id);
    const html = await getPage(withPage(path, pageNo));
    return listResult(html, pageNo);
  },

  async search(arg) {
    const keyword = String((arg && arg.keyword) || '').trim();
    const pageNo = Math.max(1, parseInt(arg && arg.page, 10) || 1);
    if (!keyword) return { items: [], page: pageNo, hasMore: false };
    // 直接粘贴视频链接或 viewkey 时，直达该视频。
    const keyMatch = /viewkey=([A-Za-z0-9]+)/.exec(keyword) || /^(ph[0-9a-f]{10,})$/i.exec(keyword);
    if (keyMatch && pageNo === 1) {
      return { items: [{ id: keyMatch[1], title: '视频 ' + keyMatch[1], remarks: '直达' }], page: 1, hasMore: false };
    }
    const html = await getPage('/video/search?search=' + encodeURIComponent(keyword) + '&page=' + pageNo);
    return listResult(html, pageNo);
  },

  async detail(arg) {
    const viewkey = String((arg && arg.id) || '').trim();
    if (!viewkey) throw host.error('E_PARSE', '缺少视频 id');
    const html = await getPage(videoPageUrl(viewkey));
    checkVideoPage(html);
    const title = metaContent(html, 'og:title') || clean((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || [])[1]);
    if (!title) throw host.error('E_NOT_FOUND', '详情页没有标题，视频可能已下架');
    let cover = absUrl(metaContent(html, 'og:image'));
    if (!mediaAllowed(cover)) cover = '';

    const descParts = [];
    const ogDesc = metaContent(html, 'og:description');
    if (ogDesc) descParts.push(ogDesc);
    const uploader = /class="[^"]*usernameWrap[^"]*"[\s\S]{0,300}?<a[^>]*>([\s\S]*?)<\/a>/i.exec(html);
    if (uploader && clean(uploader[1])) descParts.push('上传者：' + clean(uploader[1]));

    return {
      title: title,
      cover: cover,
      coverHeaders: COVER_HEADERS,
      desc: descParts.join('\n'),
      lines: [{ name: 'Pornhub', episodes: [{ id: viewkey, name: '正片' }] }],
    };
  },

  async play(arg) {
    const viewkey = String((arg && (arg.episodeId || arg.id)) || '').trim();
    if (!viewkey) throw host.error('E_PARSE', '缺少视频 id');
    const html = await getPage(videoPageUrl(viewkey));
    checkVideoPage(html);
    const streams = await collectStreams(html, viewkey);
    if (!streams.length) {
      if (/premium/i.test(html)) {
        throw host.error('E_LOGIN_REQUIRED', '没有拿到免费播放地址，该视频可能是 Premium 专属内容');
      }
      throw host.error('E_PARSE', '没有解析到播放地址，站点页面结构可能已变化（源可能失效）');
    }
    return { streams: streams };
  },
};
