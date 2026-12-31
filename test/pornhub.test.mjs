// Pornhub 插件离线测试：用夹具 HTML 模拟宿主 host，验证五项能力。
import assert from 'node:assert';

const listHtml = `
<ul id="videoCategory">
  <li class="pcVideoListItem js-pop videoblock videoBox" data-video-id="111">
    <div class="wrap">
      <div class="phimage">
        <a href="/view_video.php?viewkey=phabc1234567" title="First &amp; Title" class="js-linkVideoThumb">
          <img class="js-videoThumb" src="https://ci.phncdn.com/videos/1/original/(m=q1)1.jpg"
               data-thumb_url="https://ci.phncdn.com/videos/1/original/(m=q1)1.jpg" alt="First &amp; Title">
          <var class="duration">12:34</var>
        </a>
      </div>
      <div class="thumbnail-info-wrapper">
        <span class="title"><a href="/view_video.php?viewkey=phabc1234567" title="First &amp; Title">First &amp; Title</a></span>
        <div class="videoDetailsBlock"><span class="views"><var>1.2M</var> views</span></div>
        <div class="usernameWrap"><a href="/model/someone">Someone</a></div>
      </div>
    </div>
  </li>
  <li class="pcVideoListItem" data-video-id="222">
    <div class="phimage">
      <a href="/view_video.php?viewkey=phdef7654321" class="js-linkVideoThumb">
        <img class="js-videoThumb" data-thumb_url="https://ei.phncdn.com/videos/2/original/2.jpg" alt="Second Video">
        <var class="duration">1:02:03</var>
      </a>
    </div>
    <span class="title"><a href="/view_video.php?viewkey=phdef7654321">Second Video</a></span>
    <span class="views"><var>345K</var></span>
  </li>
  <li class="pcVideoListItem ad">
    <a href="https://ads.example.com/click"><img src="https://ads.example.com/a.jpg" alt="ad"></a>
  </li>
  <li class="pcVideoListItem" data-video-id="111">
    <a href="/view_video.php?viewkey=phabc1234567"><img alt="dup"></a>
    <span class="title"><a href="/view_video.php?viewkey=phabc1234567">dup</a></span>
  </li>
</ul>`;

const detailHtml = `
<html><head>
<meta property="og:title" content="First &amp; Title">
<meta property="og:image" content="https://ci.phncdn.com/videos/1/original/(m=q1)1.jpg">
<meta property="og:description" content="A description">
</head><body>
<div class="userInfo"><div class="usernameWrap"><a href="/model/someone">Someone</a></div></div>
<div id="player"><script>
var flashvars_111 = {"mediaDefinitions":[
 {"format":"hls","videoUrl":"https://ev-h.phncdn.com/videos/1/720P_1500K_111.mp4/master.m3u8?validto=9999999999&hash=abc","quality":"720","height":720,"defaultQuality":true},
 {"format":"hls","videoUrl":"https:\\/\\/ev-h.phncdn.com\\/videos\\/1\\/1080P_4000K_111.mp4\\/master.m3u8?validto=9999999999","quality":"1080","height":1080},
 {"format":"mp4","videoUrl":"https://www.pornhub.com/video/get_media?s=token123","quality":"mp4"},
 {"format":"hls","videoUrl":"https://evil.example.com/x.m3u8","quality":"2160","height":2160}
],"isVertical":false,"image_url":"https://ci.phncdn.com/videos/1/original/1.jpg"};
</script></div>
</body></html>`;

const getMediaJson = JSON.stringify([
  { format: 'mp4', videoUrl: 'https://ev.phncdn.com/videos/1/480P_800K_111.mp4?validto=9999999999', quality: '480', height: 480 },
  { format: 'mp4', videoUrl: 'https://ev.phncdn.com/videos/1/720P_1500K_111.mp4?validto=9999999999', quality: '720', height: 720 },
]);

const requests = [];
globalThis.host = {
  error(code, message) { const e = new Error(message); e.code = code; return e; },
  log() {},
  http: {
    async get(url, opts) {
      requests.push({ url, opts });
      if (url.includes('/video/get_media')) return { status: 200, body: getMediaJson };
      if (url.includes('view_video.php')) return { status: 200, body: detailHtml };
      if (url.includes('/video/search')) return { status: 200, body: listHtml.replace('id="videoCategory"', 'id="videoSearchResult"') };
      if (url.includes('pornhub.com/video') || url.includes('/language/chinese')) return { status: 200, body: listHtml };
      return { status: 404, body: 'not found' };
    },
  },
};

const plugin = (await import('../pornhub/main.js')).default;

// home
const home = await plugin.home();
assert.ok(home.categories.length >= 10, 'home categories');
assert.strictEqual(home.categories[0].isHome, true);
assert.strictEqual(home.items.length, 2, 'home items deduped, ad skipped');
assert.strictEqual(home.items[0].id, 'phabc1234567');
assert.strictEqual(home.items[0].title, 'First & Title');
assert.ok(home.items[0].cover.includes('phncdn.com'));
assert.strictEqual(home.items[0].coverHeaders.Referer, 'https://www.pornhub.com/', 'cover needs Referer (phncdn hotlink protection)');
assert.ok(home.items[1].coverHeaders.Referer.includes('pornhub.com'));
assert.ok(home.items[0].remarks.includes('12:34'));
assert.ok(home.items[0].remarks.includes('1.2M'));

// category
const cat = await plugin.category({ id: 'asian', page: 2 });
assert.strictEqual(cat.items.length, 2);
assert.ok(requests.at(-1).url.includes('c=1') && requests.at(-1).url.includes('page=2'));
await assert.rejects(() => plugin.category({ id: 'nope', page: 1 }), /未知分类/);

// search
const search = await plugin.search({ keyword: 'hello world', page: 1 });
assert.strictEqual(search.items.length, 2);
assert.ok(requests.at(-1).url.includes('search=hello%20world'));
const direct = await plugin.search({ keyword: 'https://www.pornhub.com/view_video.php?viewkey=phabc1234567', page: 1 });
assert.strictEqual(direct.items[0].id, 'phabc1234567');

// detail
const detail = await plugin.detail({ id: 'phabc1234567' });
assert.strictEqual(detail.title, 'First & Title');
assert.ok(detail.cover.includes('phncdn.com'));
assert.strictEqual(detail.coverHeaders.Referer, 'https://www.pornhub.com/');
assert.ok(detail.desc.includes('Someone'));
assert.strictEqual(detail.lines[0].episodes[0].id, 'phabc1234567');

// play: HLS 高到低在前，其次 MP4；未声明域名被过滤；get_media 被展开
const play = await plugin.play({ episodeId: 'phabc1234567', id: 'phabc1234567' });
assert.strictEqual(play.streams.length, 4, JSON.stringify(play.streams, null, 1));
assert.deepStrictEqual(play.streams.map(s => s.name), ['1080P · HLS', '720P · HLS', '720P · MP4', '480P · MP4']);
assert.deepStrictEqual(play.streams.map(s => s.format), ['hls', 'hls', 'mp4', 'mp4']);
assert.ok(play.streams.every(s => s.headers.Referer.includes('viewkey=phabc1234567')));
assert.ok(!play.streams.some(s => s.url.includes('example.com')));

// 拦截页应报明确错误而不是空列表
globalThis.host.http.get = async () => ({ status: 200, body: '<html><title>Just a moment...</title>cloudflare</html>' });
await assert.rejects(() => plugin.category({ id: 'hot', page: 1 }), (e) => e.code === 'E_CF_REQUIRED');

console.log('ALL TESTS PASSED');
