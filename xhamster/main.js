// xHamster 插件 for i短剧 (idj1)
// 列表/搜索解析 thumb-list 卡片；播放优先取页面内明文 HLS，
// 其次 initials JSON 的 sources，老格式混淆地址做 xor/rot13 解码兜底。

const BASE = 'https://xhamster.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Referer: BASE + '/',
};
const COVER_HEADERS = { Referer: BASE + '/', 'User-Agent': UA };

const CATEGORIES = [
  { id: 'newest', name: '最新', path: '/newest', isHome: true },
  { id: 'best', name: '最佳', path: '/best' },
  { id: 'most-viewed', name: '最多观看', path: '/most-viewed' },
  { id: '4k', name: '4K', path: '/4k' },
  { id: 'chinese', name: '国产', path: '/categories/chinese' },
  { id: 'asian', name: '亚洲', path: '/categories/asian' },
  { id: 'japanese', name: '日本', path: '/categories/japanese' },
  { id: 'korean', name: '韩国', path: '/categories/korean' },
  { id: 'amateur', name: '业余', path: '/categories/amateur' },
  { id: 'cosplay', name: 'Cosplay', path: '/categories/cosplay' },
  { id: 'anal', name: 'Anal', path: '/categories/anal' },
  { id: 'big-tits', name: 'Big Tits', path: '/categories/big-tits' },
  { id: 'blonde', name: 'Blonde', path: '/categories/blonde' },
  { id: 'bdsm', name: 'BDSM', path: '/categories/bdsm' },
  { id: 'milf', name: 'MILF', path: '/categories/milf' },
];

function categoryPath(id) {
  for (let i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return CATEGORIES[i].path;
  return '';
}

function clean(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function attr(tag, name) {
  const re = new RegExp(name + '\\s*=\\s*"([^"]*)"', 'i');
  const m = re.exec(tag || '');
  if (m) return m[1];
  const re2 = new RegExp(name + "\\s*=\\s*'([^']*)'", 'i');
  const m2 = re2.exec(tag || '');
  return m2 ? m2[1] : '';
}

function absUrl(u) {
  const s = String(u || '').replace(/\\\//g, '/').replace(/&amp;/g, '&').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (s.charAt(0) === '/') return BASE + s;
  return '';
}

function mediaAllowed(u) {
  const m = /^https?:\/\/([^/]+)/i.exec(u || '');
  if (!m) return false;
  const h = m[1].toLowerCase();
  return h === 'xhamster.com' || /\.xhamster\.com$/.test(h) ||
    /\.xhcdn\.com$/.test(h) || /\.xhpingcdn\.com$/.test(h);
}

async function getPage(url) {
  const r = await host.http.get(url, {
    responseType: 'text', timeout: 20000, headers: HEADERS, cloudflare: 'auto',
  });
  const status = r && r.status;
  const body = r && typeof r.body === 'string' ? r.body : '';
  if (status === 404) throw host.error('E_NOT_FOUND', '页面不存在或视频已下架');
  if (status === 403 || status === 429) {
    throw host.error('E_RATE_LIMIT', '站点拒绝了请求（HTTP ' + status + '），可能是地区限制或反爬，换个网络/代理节点再试');
  }
  if (!body) throw host.error('E_NET', '站点没有返回内容（HTTP ' + status + '）');
  if (/just a moment|attention required|cf-challenge/i.test(body) && body.indexOf('thumb-list') < 0 && body.indexOf('initials') < 0) {
    throw host.error('E_CF_REQUIRED', '站点触发了 Cloudflare 验证，请按 App 提示完成验证后重试');
  }
  return body;
}

/** 解析列表卡片：.thumb-list__item，兜底扫 /videos/ 链接。 */
function parseList(html) {
  const items = [];
  const seen = {};
  const chunks = String(html || '').split('thumb-list__item');
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i].slice(0, 6000);
    const linkMatch = /href="([^"]*\/videos\/[^"]+)"/i.exec(chunk);
    if (!linkMatch) continue;
    const pageUrl = absUrl(linkMatch[1]);
    const idMatch = /\/videos\/([^/?#]+)/.exec(pageUrl);
    if (!idMatch) continue;
    const id = idMatch[1];
    if (seen[id]) continue;

    const imgTagMatch = /<img[^>]*>/i.exec(chunk);
    const imgTag = imgTagMatch ? imgTagMatch[0] : '';
    let title = '';
    const titleMatch = /video-thumb-info[\s\S]{0,300}?<a[^>]*>([\s\S]*?)<\/a>/i.exec(chunk);
    if (titleMatch) title = clean(titleMatch[1]);
    if (!title) title = clean(attr(imgTag, 'alt'));
    if (!title) {
      const aTag = /<a[^>]*\/videos\/[^>]*>/i.exec(chunk);
      if (aTag) title = clean(attr(aTag[0], 'title'));
    }
    if (!title) continue;

    let cover = absUrl(attr(imgTag, 'src') || attr(imgTag, 'data-src'));
    if (!mediaAllowed(cover)) cover = '';

    const durMatch = /data-role="video-duration"[^>]*>([^<]+)</i.exec(chunk) ||
      /class="[^"]*duration[^"]*"[^>]*>\s*([0-9]+(?::[0-9]{2})+)\s*</i.exec(chunk);
    const viewsMatch = /video-thumb-views[^>]*>([^<]+)</i.exec(chunk);
    const remarks = [];
    if (durMatch) remarks.push(clean(durMatch[1]));
    if (viewsMatch) remarks.push(clean(viewsMatch[1]));

    seen[id] = 1;
    const item = { id: id, title: title, remarks: remarks.join(' · ') };
    if (cover) { item.cover = cover; item.coverHeaders = COVER_HEADERS; }
    items.push(item);
  }
  return items;
}

function listResult(html, pageNo) {
  const items = parseList(html);
  if (!items.length && pageNo <= 1) {
    if (/no videos|no results|not found/i.test(html)) return { items: [], page: pageNo, hasMore: false };
    throw host.error('E_PARSE', '没有解析到视频列表，站点页面结构可能已变化（源可能失效）');
  }
  return { items: items, page: pageNo, hasMore: items.length >= 30 };
}

function metaContent(html, property) {
  const re = new RegExp('<meta[^>]+property="' + property + '"[^>]*>', 'i');
  const m = re.exec(html);
  if (m) return clean(attr(m[0], 'content'));
  const re2 = new RegExp('<meta[^>]+content="([^"]*)"[^>]+property="' + property + '"', 'i');
  const m2 = re2.exec(html);
  return m2 ? clean(m2[1]) : '';
}

/** initials-script 里的 JSON（initials=...;）。 */
function parseInitials(html) {
  const m = /id=['"]initials-script['"][^>]*>([\s\S]*?)<\/script>/i.exec(html) ||
    /window\.initials\s*=\s*(\{[\s\S]*?\})\s*;\s*\n/i.exec(html);
  if (!m) return null;
  let text = m[1].trim();
  const eq = text.indexOf('initials=');
  if (eq >= 0) text = text.slice(eq + 'initials='.length);
  if (text.charAt(text.length - 1) === ';') text = text.slice(0, -1);
  try { return JSON.parse(text); } catch (e) { return null; }
}

function b64DecodeText(s) {
  try {
    if (host.codec && host.codec.base64Decode) return host.codec.base64Decode(s);
  } catch (e) { /* fallthrough */ }
  return '';
}

/** 老格式混淆：base64("xor_...") / base64("rot13_...")。 */
function decipherUrl(u) {
  const s = String(u || '');
  if (/^https?:\/\//i.test(s)) return s;
  const decoded = b64DecodeText(s);
  const idx = decoded.indexOf('_');
  if (idx < 0) return '';
  const type = decoded.slice(0, idx);
  const cipher = decoded.slice(idx + 1);
  if (type === 'rot13') {
    return cipher.replace(/[a-zA-Z]/g, function (c) {
      const base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode(base + (c.charCodeAt(0) - base + 13) % 26);
    });
  }
  if (type === 'xor') {
    const key = 'xh7999';
    let out = '';
    for (let i = 0; i < cipher.length; i++) {
      out += String.fromCharCode(cipher.charCodeAt(i) ^ key.charCodeAt(i % key.length));
    }
    return out;
  }
  return '';
}

function qualityOf(label) {
  const m = /(\d{3,4})/.exec(String(label || ''));
  return m ? parseInt(m[1], 10) : 0;
}

function collectStreams(html, pageUrl) {
  const streams = [];
  const seen = {};
  const push = function (url, name) {
    const u = absUrl(decipherUrl(url));
    if (!u || seen[u] || !mediaAllowed(u)) return;
    const isHls = /\.m3u8(?:[?#]|$)/i.test(u) || u.indexOf('/media=hls') >= 0;
    const isMp4 = /\.mp4(?:[?#]|$)/i.test(u);
    if (!isHls && !isMp4) return;
    seen[u] = 1;
    streams.push({
      url: u,
      format: isHls ? 'hls' : 'mp4',
      name: name || (isHls ? 'HLS' : 'MP4'),
      headers: { Referer: pageUrl, 'User-Agent': UA },
      _q: qualityOf(name),
    });
  };

  // 1) 页面明文 HLS（video-nss.xhcdn.com ... .m3u8）
  const unescaped = String(html || '').replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const m3u8Re = /https?:\/\/[a-z0-9.-]*xhcdn\.com\/[^\s"'<>]+\.m3u8[^\s"'<>]*/gi;
  let mm;
  while ((mm = m3u8Re.exec(unescaped)) !== null) push(mm[0], 'HLS');

  // 2) initials JSON sources
  const initials = parseInitials(html);
  const walk = function (node, label) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(function (n) { walk(n, label); }); return; }
    const url = node.url || node.link || node.fallback;
    if (typeof url === 'string' && url) {
      const q = node.label || node.quality || label || '';
      push(url, q ? String(q) + (/^\d+$/.test(String(q)) ? 'P' : '') : '');
    }
    Object.keys(node).forEach(function (k) {
      if (k === 'download') return;
      walk(node[k], k);
    });
  };
  if (initials) {
    if (initials.xplayerSettings) walk(initials.xplayerSettings.sources, '');
    if (initials.videoModel) walk(initials.videoModel.sources, '');
  }

  streams.sort(function (a, b) {
    if (a.format !== b.format) return a.format === 'hls' ? -1 : 1;
    return b._q - a._q;
  });
  streams.forEach(function (s) { delete s._q; });
  return streams;
}

function videoPageUrl(id) {
  return BASE + '/videos/' + encodeURIComponent(id);
}

export default {
  async home() {
    const categories = CATEGORIES.map(function (c) {
      const out = { id: c.id, name: c.name };
      if (c.isHome) out.isHome = true;
      return out;
    });
    try {
      const html = await getPage(BASE + '/newest');
      return { categories: categories, items: parseList(html).slice(0, 60) };
    } catch (e) {
      if (host.log) host.log('home 列表失败: ' + (e && e.message ? e.message : e));
      return { categories: categories, items: [] };
    }
  },

  async category(arg) {
    const id = String((arg && arg.id) || 'newest');
    const pageNo = Math.max(1, parseInt(arg && arg.page, 10) || 1);
    const path = categoryPath(id);
    if (!path) throw host.error('E_PARSE', '未知分类: ' + id);
    const url = BASE + path + (pageNo > 1 ? '/' + pageNo : '');
    const html = await getPage(url);
    return listResult(html, pageNo);
  },

  async search(arg) {
    const keyword = String((arg && arg.keyword) || '').trim();
    const pageNo = Math.max(1, parseInt(arg && arg.page, 10) || 1);
    if (!keyword) return { items: [], page: pageNo, hasMore: false };
    const linkMatch = /\/videos\/([^/?#]+)/.exec(keyword);
    if (linkMatch && pageNo === 1) {
      return { items: [{ id: linkMatch[1], title: '视频 ' + linkMatch[1], remarks: '直达' }], page: 1, hasMore: false };
    }
    const html = await getPage(BASE + '/search/' + encodeURIComponent(keyword) + '?page=' + pageNo);
    return listResult(html, pageNo);
  },

  async detail(arg) {
    const id = String((arg && arg.id) || '').trim();
    if (!id) throw host.error('E_PARSE', '缺少视频 id');
    const html = await getPage(videoPageUrl(id));
    if (/videoClosed|video is unavailable|video not found/i.test(html) && html.indexOf('initials') < 0) {
      throw host.error('E_NOT_FOUND', '该视频已被删除或不可用');
    }
    const initials = parseInitials(html);
    const vm = (initials && initials.videoModel) || {};
    const title = clean(vm.title) || metaContent(html, 'og:title');
    if (!title) throw host.error('E_NOT_FOUND', '详情页没有标题，视频可能已下架');
    let cover = absUrl(vm.thumb || vm.thumbnail || metaContent(html, 'og:image'));
    if (!mediaAllowed(cover)) cover = '';
    const descParts = [];
    if (vm.author && vm.author.name) descParts.push('上传者：' + clean(vm.author.name));
    const ogDesc = metaContent(html, 'og:description');
    if (ogDesc) descParts.push(ogDesc);
    return {
      title: title,
      cover: cover,
      coverHeaders: COVER_HEADERS,
      desc: descParts.join('\n'),
      lines: [{ name: 'xHamster', episodes: [{ id: id, name: '正片' }] }],
    };
  },

  async play(arg) {
    const id = String((arg && (arg.episodeId || arg.id)) || '').trim();
    if (!id) throw host.error('E_PARSE', '缺少视频 id');
    const pageUrl = videoPageUrl(id);
    const html = await getPage(pageUrl);
    const streams = collectStreams(html, pageUrl);
    if (!streams.length) {
      throw host.error('E_PARSE', '没有解析到播放地址，站点可能换了混淆方式（源可能失效）');
    }
    return { streams: streams };
  },
};
