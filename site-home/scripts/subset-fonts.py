#!/usr/bin/env python3
"""
按 src/content.ts 里实际出现的字，重新生成字体子集。

什么时候需要运行：修改中文文案、用到了新的汉字之后。
不运行也不会出错，只是新字会回退到系统字体（苹方 / 微软雅黑），看起来不统一。

    pip install fonttools brotli
    python3 scripts/subset-fonts.py

字体来源（均为 SIL Open Font License 1.1）：
  未来荧黑 Glow Sans SC   https://github.com/welai/glow-sans
  TASA Orbiter            https://github.com/google/fonts/tree/main/ofl/tasaorbiter
"""
import re
import subprocess
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "fonts"
CACHE = Path(tempfile.gettempdir()) / "socrates-fonts"

GLOW = "https://github.com/welai/glow-sans/releases/download/v0.93/GlowSansSC-Normal-v0.93.zip"
ORBITER = "https://raw.githubusercontent.com/google/fonts/main/ofl/tasaorbiter/TASAOrbiter%5Bwght%5D.ttf"
CJK = r"[\u3000-\u303f\u3400-\u9fff\uff00-\uffef\u2018-\u201d\u2026]"


def fetch(url: str, name: str) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / name
    if not path.exists():
        print("下载", name)
        urllib.request.urlretrieve(url, path)
    return path


def subset(src: Path, out: str, *args: str) -> None:
    target = OUT / out
    subprocess.run(
        [
            "pyftsubset",
            str(src),
            "--flavor=woff2",
            f"--output-file={target}",
            "--layout-features=*",
            "--no-hinting",
            "--desubroutinize",
            *args,
        ],
        check=True,
    )
    print(f"{out}  {target.stat().st_size / 1024:.0f} KB")


def main() -> None:
    text = (ROOT / "src" / "content.ts").read_text(encoding="utf-8")
    glyphs = "".join(sorted(set(re.findall(CJK, text))))
    print(f"用到 {len(glyphs)} 个中文字符")

    member = "GlowSansSC-Normal-Regular.otf"
    otf = CACHE / member
    if not otf.exists():
        with zipfile.ZipFile(fetch(GLOW, "glow.zip")) as z:
            z.extract(member, CACHE)

    subset(otf, "glow-regular.woff2", f"--text={glyphs}")
    subset(
        fetch(ORBITER, "orbiter.ttf"),
        "orbiter.woff2",
        "--unicodes=U+0020-007E,U+00A0-00FF,U+2010-2015,U+2018-201D,U+2026",
    )


if __name__ == "__main__":
    main()
