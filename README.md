# i短剧插件订阅

给 [iDuanJu / i短剧](https://github.com/my-name-is-alan/iDuanJu) 用的 idj1 插件，通过订阅地址更新，不用每次手动导入文件。

## 订阅地址

订阅地址：

```
https://raw.githubusercontent.com/lcq1305164447/iduanju-plugins/main/subscription.json
```

在 i短剧里：**我的 → 插件 → 右上角 + → 添加订阅地址**，粘贴上面的地址。之后每次有新版，在插件页点右上角**检查更新**（同步图标），有更新会标出来，点一下就装好，不用再传文件。

## 插件列表

- **Pornhub**（`pornhub/`，成人插件）：分类、搜索、详情、多清晰度 HLS/MP4 播放。需在片源管理里打开成人内容后显示。
- **INSAV**（`insav/`）、**AVPLE**（`avple/`）、**海角情**（`haijiaolove/`）、**AI淫航**（`aiyinhang/`）、**黄果短剧榜**（`huangguotop/`）、**尤物百科**（`u5book/`）：仓库主人自用的第三方插件镜像，作者信息见各自 `manifest.json`，内容未做修改，仅通过本订阅统一更新。

## 发新版流程

1. 改 `pornhub/main.js`，把 `pornhub/manifest.json` 的 `version` 调大
2. 跑 `python3 pack.py`（同步 `subscription.json` 里的版本号并重新打包 `pornhub.idjplugin`）
3. `git add -A && git commit && git push`
