import assert from 'node:assert';

const listHtml = `
<div class="thumb-list thumb-list--sidebar">
 <div class="thumb-list__item">
  <a class="role-pop" href="/videos/test-video-one-xhAbC12"><img src="https://ic-vt-nss.xhcdn.com/a/abc/001/1280x720.1.jpg" alt="Test One"></a>
  <div class="video-thumb-info"><a href="/videos/test-video-one-xhAbC12">Test One &amp; More</a>
  <span class="video-thumb-views">1.2M views</span></div>
  <div data-role="video-duration">12:34</div>
 </div>
 <div class="thumb-list__item">
  <a class="role-pop" href="/videos/second-video-1234567"><img src="https://thumb-nss.xhcdn.com/a/def/002/1280x720.2.jpg" alt="Second"></a>
  <div class="video-thumb-info"><a href="/videos/second-video-1234567">Second</a></div>
  <div data-role="video-duration">3:21</div>
 </div>
</div>`;

const initials = {
  videoModel: {
    title: 'Test One', thumb: 'https://ic-vt-nss.xhcdn.com/a/abc/001/1280x720.1.jpg',
    author: { name: 'uploader1' },
    sources: { mp4: [{ label: '720', url: 'https://video-nss.xhcdn.com/key,999/media=mp4/720.mp4' }] },
  },
  xplayerSettings: { sources: { hls: { url: 'https://video-nss.xhcdn.com/key,999/media=hls4/multi=1/master.m3u8' } } },
};
const detailHtml = `<meta property="og:title" content="Test One">
<script id='initials-script'>initials=${JSON.stringify(initials)};</script>`;

globalThis.host = {
  http: { get: async (url) => ({ status: 200, body: url.includes('/videos/') ? detailHtml : listHtml }) },
  error: (code, msg) => Object.assign(new Error(msg), { code }),
  log: () => {},
  codec: { base64Decode: (s) => Buffer.from(s, 'base64').toString('utf8') },
};

const plugin = (await import('../xhamster/main.js')).default;

const home = await plugin.home();
assert.equal(home.categories[0].id, 'newest');
assert.equal(home.items.length, 2);
assert.equal(home.items[0].id, 'test-video-one-xhAbC12');
assert.equal(home.items[0].title, 'Test One & More');
assert.ok(home.items[0].cover.includes('xhcdn.com'));
assert.ok(home.items[0].remarks.includes('12:34'));

const cat = await plugin.category({ id: 'asian', page: 2 });
assert.equal(cat.items.length, 2);

const detail = await plugin.detail({ id: 'test-video-one-xhAbC12' });
assert.equal(detail.title, 'Test One');
assert.ok(detail.desc.includes('uploader1'));

const play = await plugin.play({ episodeId: 'test-video-one-xhAbC12' });
assert.ok(play.streams.length >= 2);
assert.equal(play.streams[0].format, 'hls');
assert.ok(play.streams.some((s) => s.format === 'mp4' && s.name.includes('720')));

console.log('ALL TESTS PASSED');
