#!/usr/bin/env python3
"""把 pornhub/{manifest.json, main.js} 打包成 pornhub.idjplugin。

格式与 iDuanJu 官方 scripts/pack-plugins.py 一致：
JSON 对象 {manifest, files:{entry: source}}，并写入
manifest.integrity.files[entry] = "sha256-<base64>"。
改完 main.js 后先把 manifest.json 的 version 调大，再跑本脚本。
"""
import base64
import hashlib
import json
import os

root = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(root, "pornhub")
manifest = json.load(open(os.path.join(src, "manifest.json"), encoding="utf-8"))
entry = manifest["entry"]
code = open(os.path.join(src, entry), "rb").read()
digest = "sha256-" + base64.b64encode(hashlib.sha256(code).digest()).decode()
manifest.setdefault("integrity", {})["files"] = {entry: digest}
bundle = {"manifest": manifest, "files": {entry: code.decode("utf-8")}}
out = os.path.join(root, "pornhub.idjplugin")
with open(out, "w", encoding="utf-8") as f:
    json.dump(bundle, f, ensure_ascii=False, indent=1)
    f.write("\n")
print(f"{out}: {manifest['id']} {manifest['version']} {digest}")

# 同步订阅文件里的版本号，App 靠它判断有没有更新。
sub_path = os.path.join(root, "subscription.json")
if os.path.isfile(sub_path):
    sub = json.load(open(sub_path, encoding="utf-8"))
    for entry in sub.get("plugins", []):
        if entry.get("id") == manifest["id"]:
            entry["version"] = manifest["version"]
    with open(sub_path, "w", encoding="utf-8") as f:
        json.dump(sub, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"subscription.json: {manifest['id']} -> {manifest['version']}")
