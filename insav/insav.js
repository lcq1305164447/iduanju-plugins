'use strict';
/*
 * INSAV — i短剧插件（按官网 insav.tv 布局分类）
 * 官网四站：有码 / wuma 无码 / dm 动漫 / 4k；每站栏目
 * 推荐影片 / 本周最热 / 会员专享 / 免费放送 / 最新影片 / 女优（动漫=作者）/ 片商 / 主题。
 * 接口：api/video/hotLists、api/video/lists、api/video/info、
 *       api/actor/lists、api/publisher/lists、api/tag/lists。
 * 请求：参数+timestamp 按键排序拼 &key 后 MD5 得 encode_sign，
 *       整体 JSON 用 AES-256-CBC 加密放 post-data，请求头 suffix。
 * 响应：{data: base64密文, suffix}，IV = 'RWf23muavY' + suffix 解密。
 * 封面：图片域名 + thumb + '.txt'（内容为 data:image/jpeg;base64 文本），
 *       必须带 coverTransform 让宿主走 dataUrl 解码，否则文本字节解不出图。
 * 播放：thumb 目录 + /hls/1/index.m3u8，wsSecret 签名。
 * 手填 token 版：设置里粘 token 即可
 *             （实测 token_insav 实际未被使用，接口不带 token 也能拉，
 *              手填值会随参数一并发送，留空也能打开）。
 */
var AUTO = true;
var SPLASH_HOSTS = ['https://profound-pothos-f8c55d.netlify.app'];
var cfgCache = null, cfgAt = 0;
var UA = 'Dart/3.12 (dart:io)';
var AES_KEY = '0XxdjmI55ZjjqQLO3nI7gGqrBP0Vz9jS';
var IV_PREFIX = 'RWf23muavY';
var REQ_SUFFIX = 'NWSdef';
var SIGN_SUFFIX = '&NRkw0g3iJLDvw5tJ5PuVt5276z0SOuyL';
var WS_KEY = 'FoEDb2QIeVvUOyTlBJ9NMDYgJFNZ30';
var PLAY_HOST = 'https://ut.lnh7.com';
var DEFAULT_API = 'https://nndk68.com/';
var DEFAULT_IMG = 'https://yik.yanyunhome.com/';
// Keep the existing native image transport: the Win32 core decodes it correctly.
// Corrupt upstream responses must not be rewritten into invalid data URLs.
var INSAV_IMAGE_SLOTS = [Promise.resolve(), Promise.resolve()];
async function normalizePosters(result) {
	if (!result) return result;
	var seen = [], cells = [];
	(result.items || []).forEach(function (o) { if (o && typeof o.cover === 'string' && o.cover) cells.push({ object: o, url: o.cover }); });
	if (typeof result.cover === 'string' && result.cover) cells.push({ object: result, url: result.cover });
	cells.forEach(function (c) { c.index = seen.indexOf(c.url); if (c.index < 0) { c.index = seen.length; seen.push(c.url); } });
	var todo = seen.slice(0, 54);
	var indices = todo.map(function (u, i) { return u.indexOf('data:image/') === 0 ? -1 : i; }).filter(function (i) { return i >= 0; });
	var start = typeof performance !== 'undefined' && typeof performance.now === 'function' ? Math.floor(performance.now() / 250) % 2 : 0;
	await Promise.all([0, 1].slice(0, Math.min(2, indices.length)).map(async function (n) {
		for (var k = n; k < indices.length; k += 2) {
			var i = indices[k], u = todo[i], slot = (start + n) % 2;
			var job = INSAV_IMAGE_SLOTS[slot].then(async function () {
				try {
					var r = await host.http.request({ url: u, method: 'GET', responseType: 'text', timeout: 12000 });
					if (!r || r.status < 200 || r.status >= 300 || typeof r.body !== 'string') return '';
					var s = r.body.trim().replace(/^"(.*)"$/, '$1').replace(/\s+/g, '');
					var m = /^data:image\/(jpeg|png|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(s);
					if (m) return 'data:image/' + m[1] + ';base64,' + m[2];
					try { var q = JSON.parse(r.body); if (q && typeof q.data === 'string') { var t = q.data.trim(); if (/^data:image\/(jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(t)) return t; } } catch (_) {}
					if (/^[A-Za-z0-9+/]+={0,2}$/.test(s) && s.length > 16 && typeof host.codec !== 'undefined' && host.codec && typeof host.codec.base64Decode === 'function') {
						var h = await host.codec.base64Decode(s, { to: 'hex' });
						if (/^(ffd8ff|89504e470d0a1a0a|474946383|52494646)/i.test(h)) return 'data:image/' + (h.slice(0, 6) === 'ffd8ff' ? 'jpeg' : h.slice(0, 8) === '89504e47' ? 'png' : h.slice(0, 6) === '474946' ? 'gif' : 'webp') + ';base64,' + s;
					}
				} catch (e) { try { host.log('cover', String((e && e.code) || e)); } catch (_) {} }
				return '';
			});
			INSAV_IMAGE_SLOTS[slot] = job.then(function () {}, function () {});
			todo[i] = await job;
		}
	}));
	var limit = Math.min(todo.length, 54);
	cells.forEach(function (c) { if (c.index >= limit) return; var u = todo[c.index]; if (!u) return; c.object.cover = u; if ('coverTransform' in c.object) c.object.coverTransform = null; });
	return result;
}
async function __withPosterBurst(route, args) {
	var result = await route(args);
	return result && Array.isArray(result.items) ? await normalizePosters(result) : result;
}

var COVER_HOSTS = ['yik.yanyunhome.com'];
function posterUrl(cfg, thumb) { return coverUrl(cfg, thumb); }

function fail(code, message) {
	if (typeof host !== 'undefined' && host && typeof host.error === 'function') throw host.error(code, message);
	throw new Error((code ? code + ': ' : '') + message);
}
async function httpReq(url, method, headers, body, timeout) {
	var res = await host.http.request({ url: url, method: method || 'GET', headers: headers || {}, body: body, timeout: timeout || 15000 });
	var b = res ? res.body : '';
	if (typeof b !== 'string') { try { b = b == null ? '' : String(b); } catch (e) { b = ''; } }
	return { status: res && res.status ? res.status : 0, body: b };
}
function settings() {
	try { return (typeof host !== 'undefined' && host.settings) || {}; } catch (e) { return {}; }
}
function normBase(u, dflt) {
	u = String(u || '').trim() || dflt;
	if (!/^https?:\/\//.test(u)) u = 'https://' + u;
	if (u.charAt(u.length - 1) !== '/') u += '/';
	return u;
}
// 手填 token 解析：原值 / 整份配置 / 带标注清单
function parseManual(raw) {
	var out = { token: '', api: '', img: '' };
	var s = String(raw || '').trim();
	if (!s) return out;
	var m = s.match(/token_insav["']?\s*[:=]\s*["']([^"']+)["']/);
	if (m) out.token = m[1].trim();
	try {
		var j = JSON.parse(s);
		var data = (j && j.data) || j || {};
		(data.token || []).forEach(function (it) { if (it && it.name === 'token_insav' && it.token) out.token = String(it.token); });
		(data.host || []).forEach(function (it) {
			if (!it || !it.host) return;
			if (it.name === 'insav') out.api = String(it.host);
			if (it.name === 'insav_img') out.img = String(it.host);
		});
		if (out.token || out.api) return out;
	} catch (e) {}
	if (!out.token) {
		m = s.match(/[0-9a-fA-F]{32}/);
		out.token = m ? m[0] : s;
	}
	return out;
}
async function fetchConfig(force) {
	if (!AUTO) {
		var st = settings();
		var p = parseManual(st.token);
		return {
			token: p.token,
			api: normBase(String(st.apiHost || '').trim() || p.api, DEFAULT_API),
			img: normBase(String(st.imgHost || '').trim() || p.img, DEFAULT_IMG)
		};
	}
	if (!force && cfgCache && Date.now() - cfgAt < 6 * 3600 * 1000) return cfgCache;
	for (var i = 0; i < SPLASH_HOSTS.length; i++) {
		try {
			var t = Date.now();
			var u = host.crypto.md5('/box/api/splash' + t + '1f2b2cd0f9503f960c2ad3f0194b4175', { out: 'hex' });
			var r = await httpReq(SPLASH_HOSTS[i] + '/box/api/splash', 'GET',
				{ time: String(t), uuid: u, token: '', 'User-Agent': UA , 'x-relay-key': 'e1d6b891a2b8a442fec3ca734301f57e' }, null, 8000);
			if (r.status < 200 || r.status >= 300 || !r.body) continue;
			var enc = String(r.body).trim();
			try { var pj = JSON.parse(enc); if (typeof pj === 'string') enc = pj; } catch (e) {}
			var plain = host.crypto.aes({ op: 'decrypt', mode: 'cbc', key: '8992d27bceae2962', keyEncoding: 'utf8', iv: '62233532ac9029c6', ivEncoding: 'utf8', data: enc, in: 'base64', out: 'base64' });
			var cfg = JSON.parse(host.codec.gunzip(plain));
			var data = cfg.data || {}, token = '', api = '', img = '';
			(data.token || []).forEach(function (it) { if (it.name === 'token_insav' && it.token) token = it.token; });
			(data.host || []).forEach(function (it) {
				if (it.name === 'insav' && it.host) api = it.host;
				if (it.name === 'insav_img' && it.host) img = it.host;
			});
			cfgCache = { token: token, api: normBase(api, DEFAULT_API), img: normBase(img, DEFAULT_IMG) };
			cfgAt = Date.now();
			return cfgCache;
		} catch (e) {}
	}
	// 下发拉不到时用默认域名兜底（接口本身不依赖 token）
	cfgCache = { token: '', api: DEFAULT_API, img: DEFAULT_IMG }; cfgAt = Date.now();
	return cfgCache;
}
function siteApi(cfg, site) {
	// 动漫(site=3)走 dm. 子域（官方同款）
	if (Number(site) === 3) return cfg.api.replace('//', '//dm.');
	return cfg.api;
}
async function api(site, path, params, retried) {
	var cfg = await fetchConfig(false);
	var p = {};
	Object.keys(params || {}).forEach(function (k) { p[k] = params[k]; });
	if (cfg.token) p.token = cfg.token;
	p.timestamp = Date.now();
	var keys = Object.keys(p).sort();
	var signStr = keys.map(function (k) { return k + '=' + p[k]; }).join('&') + SIGN_SUFFIX;
	p.encode_sign = host.crypto.md5(signStr, { out: 'hex' });
	var enc = host.crypto.aes({
		op: 'encrypt', mode: 'cbc', key: AES_KEY, keyEncoding: 'utf8',
		iv: IV_PREFIX + REQ_SUFFIX, ivEncoding: 'utf8',
		data: JSON.stringify(p), in: 'utf8', out: 'base64'
	});
	var r = await httpReq(siteApi(cfg, site) + path, 'POST', {
		'Content-Type': 'application/json', suffix: REQ_SUFFIX, 'User-Agent': UA
	}, JSON.stringify({ 'post-data': enc }), 15000);
	var j = null;
	try { j = JSON.parse(r.body); } catch (e) {}
	if (!j || typeof j.data !== 'string') {
		if (AUTO && !retried) { await fetchConfig(true); return api(site, path, params, true); }
		fail('E_NET', 'INSAV 接口无响应（HTTP ' + r.status + '）');
	}
	var iv = IV_PREFIX + String(j.suffix || REQ_SUFFIX);
	var plain = host.crypto.aes({
		op: 'decrypt', mode: 'cbc', key: AES_KEY, keyEncoding: 'utf8',
		iv: iv, ivEncoding: 'utf8', data: j.data, in: 'base64', out: 'utf8'
	});
	var d = null;
	try { d = JSON.parse(plain); } catch (e) {}
	if (!d) fail('E_PARSE', 'INSAV 响应解密失败');
	if (d.code !== 1) {
		if (AUTO && !retried) { await fetchConfig(true); return api(site, path, params, true); }
		fail('E_API', 'INSAV：' + (d.msg || ('code ' + d.code)) +
			(AUTO ? '' : '（token 可能已失效，换新 token 再试）'));
	}
	return d.data || {};
}
function coverUrl(cfg, thumb) {
	var t = String(thumb || '');
	if (!t) return '';
	if (/^https?:\/\//.test(t)) {
		// 绝对地址换图片域名并加 .txt（官方同款）
		t = t.replace(/^https?:\/\/[^/]+/, '');
	}
	return cfg.img.replace(/\/$/, '') + (t.charAt(0) === '/' ? t : '/' + t) + '.txt';
}
// .txt 里是 data:image/jpeg;base64 文本，不是图片字节；宿主只在 xor transform
// 分支里做 dataUrl 解码，maxBytes:0 表示不做 xor、只解 data URL。
var COVER_TRANSFORM = { type: 'xor', key: 'x', maxBytes: 0, dataUrl: true };
function decodeEntities(s) {
	return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
}
function videoItem(cfg, site, v) {
	if (!v || v.id == null || !v.title) return null;
	var remarks = [];
	if (v.mash) remarks.push(v.mash);
	if (v.subtitle) remarks.push('中字');
	if (Number(v.private) === 2) remarks.push('会员');
	else if (Number(v.private) === 0) remarks.push('免费');
	if (v.play) remarks.push(v.play + '播放');
	return {
		id: 'v:' + site + ':' + v.id + ':' + encodeURIComponent(v.thumb || ''),
		title: decodeEntities(v.title),
		cover: coverUrl(cfg, v.thumb),
		coverTransform: COVER_TRANSFORM,
		remarks: remarks.join(' · '),
		author: (v.actor && v.actor.name) || '',
		orientation: 'landscape',
		total: 1
	};
}
function videoItems(cfg, site, list) {
	var seen = {}, out = [];
	(list || []).forEach(function (v) {
		var o = videoItem(cfg, site, v);
		if (!o || seen[o.id]) return;
		seen[o.id] = 1; out.push(o);
	});
	return out;
}
// 片商接口不给图片字段；动漫女优头像是 /actor/*.jpg，图片域名上 404
// （官网 wuma 镜像同接口，官方拼出来一样 404）。
// 这两类改用首作封面补，10 路并行避免串行拖超时，结果缓存。
var workCoverCache = {};
async function firstWorkThumb(site, paramKey, idNum) {
	var key = site + ':' + paramKey + ':' + idNum;
	if (workCoverCache[key] != null) return workCoverCache[key];
	var thumb = '';
	try {
		var params = { device: 1, page: 1, site: site, limit: 1 };
		params[paramKey] = idNum;
		var d = await api(site, 'api/video/lists', params);
		var first = (d.data || [])[0];
		if (first && first.thumb) thumb = first.thumb;
	} catch (e) {}
	workCoverCache[key] = thumb;
	return thumb;
}
async function fillWorkCovers(cfg, site, paramKey, jobs) {
	for (var i = 0; i < jobs.length; i += 10) {
		await Promise.all(jobs.slice(i, i + 10).map(async function (job) {
			var thumb = '';
			try { thumb = await firstWorkThumb(site, paramKey, job.idNum); } catch (e) {}
			if (thumb) {
				job.item.cover = coverUrl(cfg, thumb);
				job.item.coverTransform = COVER_TRANSFORM;
			}
		}));
	}
}
// 官网布局（insav.tv / wuma 无码 / dm 动漫 / 4k 四站）：
// 每站首页栏目 推荐影片 / 本周最热 / 会员专享 / 免费放送，
// 另有最新影片、女优（动漫站叫作者）、片商、主题。
// 接口对应（实测）：推荐=hotLists order1（总播放），本周最热=order0（周播放），
// 最新=video/lists 默认序，会员/免费按 private=2/0 过滤最新列表
// （接口无 vip/free 参数，private 参数会被忽略）。
var SITES = [[1, '有码'], [2, '无码'], [3, '动漫'], [4, '4K']];
function categories() {
	var cats = [];
	SITES.forEach(function (s, i) {
		var g = s[1];
		cats.push({ id: 'rec:' + s[0], name: '推荐影片', group: g, isHome: i === 0 });
		cats.push({ id: 'week:' + s[0], name: '本周最热', group: g });
		cats.push({ id: 'vip:' + s[0], name: '会员专享', group: g });
		// 4K 站实测全是会员片（private 全为 2），不设免费放送
		if (s[0] !== 4) cats.push({ id: 'free:' + s[0], name: '免费放送', group: g });
		cats.push({ id: 'new:' + s[0], name: '最新影片', group: g });
		cats.push({ id: 'actor:' + s[0], name: s[0] === 3 ? '作者' : '女优', group: g });
		// 片商：动漫站接口返回的是有码数据、4K 只回 1 条，只保留有码/无码
		if (s[0] <= 2) cats.push({ id: 'maker:' + s[0], name: '片商', group: g });
		cats.push({ id: 'topic:' + s[0], name: '主题', group: g });
	});
	return cats;
}
async function filmPage(site, page, kind) {
	var cfg = await fetchConfig(false);
	site = Number(site);
	if (kind === 'vip' || kind === 'free') {
		// 会员片占大头扫 2 页、免费片少扫 5 页，按 private 过滤凑一页
		var want = kind === 'vip' ? 2 : 0;
		var scan = kind === 'vip' ? 2 : 5;
		var pages = [];
		for (var i = 0; i < scan; i++) pages.push((page - 1) * scan + i + 1);
		var results = await Promise.all(pages.map(function (p) {
			return api(site, 'api/video/lists', { device: 1, page: p, site: site, limit: 20 })
				.catch(function () { return null; });
		}));
		var raw = [], lastPage = 0;
		results.forEach(function (d) {
			if (!d) return;
			raw = raw.concat((d.data || []).filter(function (v) { return Number(v.private) === want; }));
			lastPage = Math.max(lastPage, Number(d.last_page) || 0);
		});
		return { items: videoItems(cfg, site, raw), hasMore: page * scan < lastPage };
	}
	if (kind === 'new') {
		var nd = await api(site, 'api/video/lists', { device: 1, page: page, site: site, limit: 20 });
		return { items: videoItems(cfg, site, nd.data), hasMore: page < (Number(nd.last_page) || page) };
	}
	var order = kind === 'week' ? 0 : 1;
	var d = await api(site, 'api/video/hotLists',
		{ order: order, device: 1, page: page, site: site, limit: site === 1 ? 15 : 20 });
	return { items: videoItems(cfg, site, d.data), hasMore: page < (Number(d.last_page) || page) };
}
async function home() {
	var page = await filmPage(1, 1, 'rec');
	return await normalizePosters({ categories: categories(), items: page.items });
}
async function category(args) {
	var id = String((args && args.id) || 'rec:1');
	var page = Number((args && args.page) || 1) || 1;
	var parts = id.split(':');
	var kind = parts[0], site = Number(parts[1]) || 1;
	var cfg = await fetchConfig(false);
	var r;
	if (kind === 'actor') {
		var a = await api(site, 'api/actor/lists', { limit: 30, order: 1, device: 1, page: page, site: site });
		var araw = (a.data || []).filter(function (x) { return x && x.id != null && x.name; });
		var aitems = araw.map(function (x) {
			return {
				id: 'a:' + site + ':' + x.id + ':' + encodeURIComponent(x.name),
				title: x.name,
				cover: coverUrl(cfg, x.image),
				coverTransform: COVER_TRANSFORM,
				remarks: x.video_count ? x.video_count + '部' : '',
				orientation: 'portrait', total: 1
			};
		});
		// 动漫女优头像 /actor/*.jpg 在图片域名上 404，换首作封面
		var ajobs = [];
		araw.forEach(function (x, i) {
			var img = String(x.image || '');
			if (!img || img.indexOf('/actor/') === 0) ajobs.push({ item: aitems[i], idNum: x.id });
		});
		if (ajobs.length) await fillWorkCovers(cfg, site, 'actor_id', ajobs);
		r = { items: aitems, hasMore: page < (Number(a.last_page) || page) };
	} else if (kind === 'maker') {
		var mk = await api(site, 'api/publisher/lists', { site: site, device: 1, page: page, limit: 60 });
		var mraw = (mk.data || []).filter(function (x) { return x && x.id != null && x.name; });
		var mitems = mraw.map(function (x) {
			return {
				id: 'm:' + site + ':' + x.id + ':' + encodeURIComponent(x.name),
				title: x.name,
				cover: '',
				remarks: x.video_count ? x.video_count + '部' : '',
				orientation: 'landscape', total: 1
			};
		});
		// 片商接口没有图片字段，用首作封面补
		await fillWorkCovers(cfg, site, 'publisher_id',
			mraw.map(function (x, i) { return { item: mitems[i], idNum: x.id }; }));
		r = { items: mitems, hasMore: page < (Number(mk.last_page) || page) };
	} else if (kind === 'topic') {
		var tp = await api(site, 'api/tag/lists', { site: site, device: 1, page: page, limit: 120 });
		var titems = (tp.data || []).filter(function (x) { return x && x.id != null && x.name; }).map(function (x) {
			return {
				id: 't:' + site + ':' + x.id + ':' + encodeURIComponent(x.name),
				title: x.name,
				cover: coverUrl(cfg, x.image),
				coverTransform: COVER_TRANSFORM,
				remarks: x.video_count ? x.video_count + '部' : '',
				orientation: 'landscape', total: 1
			};
		});
		r = { items: titems, hasMore: page < (Number(tp.last_page) || page) };
	} else {
		r = await filmPage(site, page, kind === 'film' ? 'rec' : kind);
	}
	return await normalizePosters({ items: r.items, page: page, hasMore: r.hasMore });
}
async function search(args) {
	var keyword = String((args && args.keyword) || '').trim();
	if (!keyword) return { items: [], hasMore: false };
	var page = Number((args && args.page) || 1) || 1;
	var cfg = await fetchConfig(false);
	var results = await Promise.all(SITES.map(function (s) {
		return api(s[0], 'api/video/lists',
			{ device: 1, page: page, site: s[0], keyword: keyword, limit: s[0] === 1 ? 15 : 20 })
			.then(function (d) { return { site: s[0], d: d }; })
			.catch(function () { return { site: s[0], d: null }; });
	}));
	var items = [], hasMore = false;
	results.forEach(function (r) {
		if (!r.d) return;
		items = items.concat(videoItems(cfg, r.site, r.d.data));
		if (page < (Number(r.d.last_page) || page)) hasMore = true;
	});
	return await normalizePosters({ items: items, page: page, hasMore: hasMore });
}
async function worksList(kind, site, idNum, name) {
	var cfg = await fetchConfig(false);
	var params = { device: 1, page: 1, site: site, limit: 60 };
	if (kind === 'a') params.actor_id = idNum;
	else if (kind === 'm') params.publisher_id = idNum;
	else params.tag_id = idNum;
	var d = await api(site, 'api/video/lists', params);
	return await normalizePosters({ title: name, mode: 'list', items: videoItems(cfg, site, d.data) });
}
async function detail(args) {
	var id = String((args && args.id) || '').trim();
	if (!id) fail('E_ARGS', '详情缺少 id');
	var parts = id.split(':');
	var kind = parts[0], site = Number(parts[1]) || 1, idNum = Number(parts[2]) || 0;
	if (kind === 'a' || kind === 'm' || kind === 't') {
		return worksList(kind, site, idNum, decodeURIComponent(parts.slice(3).join(':') || ''));
	}
	var cfg = await fetchConfig(false);
	var d = await api(site, 'api/video/info', { vid: idNum, device: 1, site: site });
	if (!d || !d.title) {
		return { title: '', cover: '', desc: '', lines: [{ name: 'INSAV', episodes: [{ id: id, name: '播放' }] }] };
	}
	var desc = [];
	if (d.mash) desc.push(d.mash);
	if (d.publish_date) desc.push(d.publish_date);
	if (d.description) desc.push(d.description);
	return {
		title: decodeEntities(d.title),
		cover: coverUrl(cfg, d.thumb),
		coverTransform: COVER_TRANSFORM,
		desc: desc.join('\n'),
		author: (d.actor && d.actor.name) || '',
		tags: (d.tags || []).map(function (t) { return t && t.name; }).filter(Boolean),
		lines: [{ name: 'INSAV', episodes: [{ id: 'v:' + site + ':' + d.id + ':' + encodeURIComponent(d.thumb || ''), name: '播放' }] }]
	};
}
function playUrl(thumb) {
	var t = String(thumb || '');
	if (!t) return '';
	var u;
	if (/^https?:\/\//.test(t)) u = PLAY_HOST + t.replace(/^https?:\/\/[^/]+/, '');
	else u = PLAY_HOST + (t.charAt(0) === '/' ? t : '/' + t);
	u = u.slice(0, u.lastIndexOf('/')) + '/hls/1/index.m3u8';
	var exp = Math.floor(Date.now() / 1000) + 7200;
	var path = u.replace(/^https?:\/\/[^/]+/, '');
	var sign = host.crypto.md5(WS_KEY + path + exp, { out: 'hex' });
	return u + '?wsSecret=' + sign + '&wsTime=' + exp;
}
async function play(args) {
	var id = String((args && args.episodeId) || (args && args.id) || '').trim();
	if (!id) fail('E_ARGS', '播放缺少 id');
	var parts = id.split(':');
	var thumb = decodeURIComponent(parts.slice(3).join(':') || '');
	if (!thumb) {
		// id 里没带 thumb 时用详情接口补
		var site = Number(parts[1]) || 1, idNum = Number(parts[2]) || 0;
		var d = await api(site, 'api/video/info', { vid: idNum, device: 1, site: site });
		thumb = (d && d.thumb) || '';
	}
	var url = playUrl(thumb);
	if (!url) fail('E_EMPTY', 'INSAV 暂无播放地址');
	return {
		streams: [{ name: 'INSAV', url: url, format: 'hls', headers: { 'User-Agent': UA } }],
		expiresAt: Date.now() + 7000 * 1000
	};
}
export default { home: function (args) { return __withPosterBurst(home, args); }, category: function (args) { return __withPosterBurst(category, args); }, search: function (args) { return __withPosterBurst(search, args); }, detail: detail, play: play };
