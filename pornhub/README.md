# Pornhub 插件（i短剧 idj1）

给 [iDuanJu / i短剧](https://github.com/my-name-is-alan/iDuanJu) 用的视频源插件，`type: "video"`、`adult: true`。

## 功能

- 首页分类：精选 / 热门 / 最新 / 最多观看 / 高分 / 最长 / 亚洲 / 中文 / Cosplay / 业余 / 动画等
- 搜索：关键词搜索；直接粘贴视频链接或 viewkey 可直达
- 详情：标题、封面、简介、上传者
- 播放：从详情页 `flashvars.mediaDefinitions` 解析多清晰度地址，HLS 优先、清晰度从高到低，另含 MP4 备用；`/video/get_media` 项会二次请求展开。地址带签名会过期，每次播放现抓现用

## 导入

1. 把 `pornhub.idjplugin` 传到手机（文件、隔空投送、网盘均可）
2. i短剧里：**我的 → 插件**，选择从文件导入（或把文件内容粘贴导入）
3. 这是成人插件：还需在**片源管理**里打开成人内容并通过 Face ID 验证，之后才会出现在首页
4. 手机网络需能直达 pornhub.com（插件跟随系统/应用代理）；地区拦截、Cloudflare 验证、Premium 专属视频会给出明确错误提示，插件不处理付费内容

## 文件

- `pornhub/manifest.json` — 身份、权限（`*.pornhub.com` 网页域名、`*.phncdn.com` 媒体域名、允许过 Cloudflare 验证）
- `pornhub/main.js` — 全部解析逻辑，单文件、无第三方依赖
- `pornhub.idjplugin` — 打包好的导入文件（含 SHA-256 integrity）
- `pack.py` — 改完源码后重新打包（记得先把 manifest 的 version 调大）
- `test/pornhub.test.mjs` — 离线夹具测试：`node test/pornhub.test.mjs`

## 更新记录

- v1.0.2：加入 GitHub 订阅更新（manifest `update.url` 指向本仓库）
- v1.0.1：修复海报大面积空白——phncdn 封面有防盗链，列表与详情的封面改走 `coverHeaders` 带站点 Referer 加载
- v1.0.0：首版

## 已知限制

- 站点改版（列表卡片 class、flashvars 结构变化）时需要更新解析规则
- 某些地区法律要求强年龄验证时插件无法绕过，会报地区错误
- 登录、收藏同步、Premium 内容未实现
