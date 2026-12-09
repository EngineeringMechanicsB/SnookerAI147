# -*- coding: utf-8 -*-
"""
把 Michelangelus 四款字型子集化 + 转 woff + base64 内嵌，生成 css/fonts.css。

为什么需要这个脚本：
  本项目双击 index.html 即以 file:// 运行，而 Chrome/Edge 自 2019 年起禁止
  file:// 页面通过 @font-face 加载外部字体文件（origin 为 null，被 CORS 拒绝），
  `src: url("../assets/fonts/x.ttf")` 在主力浏览器上一定失败。
  `data:` 属于允许的协议白名单，所以把字体 base64 内嵌进 CSS。

用法：
  1. 从微软下载中心取官方包（约 400 KB）
       https://www.microsoft.com/en-us/download/details.aspx?id=108856
  2. 解压出四个 ttf，命令行传入目录：
       python tools/build-fonts.py <含 Michelangelus-*.ttf 的目录>
     默认目录取 assets/fonts/（若你还留着源文件）。
  3. 生成 css/fonts.css（覆盖写）。

子集范围 = 可见 ASCII + 界面可能出现的少量符号。四款合计约 86 KB woff / 约 116 KB base64。
未覆盖字符（如中文）会回落到 css/style.css 里的下一档字体。

依赖：fontTools（提供 pyftsubset）。不依赖 brotli —— 出的是 woff（zlib），不是 woff2。

许可提醒：随包分发的 EULA §1a 允许在自己设备上安装/使用，§1b **不授予分发权**，
§3 亦禁止 "publish the software for others to copy" —— 项目文件夹不要外发、不要推公开仓库。
"""

import base64
import os
import sys

from fontTools import subset

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
DST = os.path.join(PROJ, "css", "fonts.css")

# 界面里可能出现、但不在 ASCII 里的符号
EXTRAS = ("°±²·×÷–—‘’“”"
          "…←→↑↓−√≈≥★♭πσ")
TEXT = "".join(chr(c) for c in range(0x20, 0x7f)) + EXTRAS

# (文件名后缀, font-weight, font-style, 注释里的显示名)
FACES = [
    ("Regular", 400, "normal", "Regular"),
    ("Italic", 400, "italic", "Italic"),
    ("Bold", 700, "normal", "Bold"),
    ("BoldItalic", 700, "italic", "Bold Italic"),
]

HEAD = """@charset "UTF-8";
/* ================================================================
   Michelangelus —— 字体内嵌（本文件由 tools/build-fonts.py 生成，勿手改）
   ================================================================
   微软 2026-10 联合梵蒂冈 Fabbrica di San Pietro 发布的文艺复兴衬线，
   纪念圣彼得大教堂祝圣 400 周年；studiogusto 设计，提炼自米开朗基罗手稿的
   比例与节奏（不是模仿笔迹）。四款：Regular / Italic / Bold / Bold Italic。

   内嵌而非引用外部文件的原因：本项目以 file:// 双击运行，而 Chrome/Edge 自
   2019 起禁止 file:// 页面经 @font-face 加载字体文件（origin 为 null，被 CORS
   拒绝）；data: 在允许的协议白名单里，所以走得通。

   子集 = 可见 ASCII + 少量符号；四款合计约 86 KB woff / 约 116 KB base64。
   未覆盖字符（如中文）回落到 css/style.css 里的下一档字体。

   许可：EULA §1a 允许在自己设备上安装与使用，§1b 不授予分发权，
   §3 禁止 "publish the software for others to copy"
   ⇒ 项目文件夹不要外发、不要推公开仓库。
   ================================================================ */

"""


def main():
    src_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(PROJ, "assets", "fonts")
    if not os.path.isdir(src_dir):
        print("找不到字体目录：%s" % src_dir)
        print("用法：python tools/build-fonts.py <含 Michelangelus-*.ttf 的目录>")
        return 1

    work = os.path.join(HERE, ".fontcache")
    os.makedirs(work, exist_ok=True)

    parts = [HEAD]
    total = 0
    for name, weight, style, label in FACES:
        src = os.path.join(src_dir, "Michelangelus-%s.ttf" % name)
        if not os.path.isfile(src):
            print("缺少字体文件：%s" % src)
            return 1
        woff = os.path.join(work, "michelangelus-%s.woff" % name.lower())
        subset.main([
            src,
            "--output-file=" + woff,
            "--flavor=woff",
            "--text=" + TEXT,
            "--layout-features=*",
            "--no-hinting",
            "--desubroutinize",
            "--name-IDs=*",
            "--drop-tables+=DSIG",
        ])
        raw = open(woff, "rb").read()
        total += len(raw)
        b64 = base64.b64encode(raw).decode("ascii")
        parts.append(
            "/* Michelangelus %s */\n"
            "@font-face {\n"
            '  font-family: "Michelangelus";\n'
            "  font-style: %s;\n"
            "  font-weight: %d;\n"
            "  font-display: swap;\n"
            '  src: url(data:font/woff;base64,%s) format("woff");\n'
            "}\n\n" % (label, style, weight, b64)
        )
        print("  %-11s %8d -> %7d bytes" % (name, os.path.getsize(src), len(raw)))

    out = "".join(parts)
    with open(DST, "w", encoding="utf-8", newline="") as f:
        f.write(out)
    print("woff 合计 %d 字节 -> %s（%d 字节）" % (total, DST, len(out)))

    # 中间产物不留：woff 已进 fonts.css，目录保持干净
    for name, _, _, _ in FACES:
        try:
            os.remove(os.path.join(work, "michelangelus-%s.woff" % name.lower()))
        except OSError:
            pass
    try:
        os.rmdir(work)
    except OSError:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
