#!/usr/bin/env python3
"""Build the production app's dynamic CJK fallback face.

Unlike the marketing site, chat and generated widgets contain arbitrary user/model
text, so a copy-derived subset inevitably turns ordinary conversation into tofu on
systems without a platform CJK font. This face carries the full GB2312 ideograph
set (the common simplified-Chinese inventory), CJK punctuation, scientific symbols,
and any additional CJK characters used by the app's own localized copy.

Usage:

  curl -L -o /tmp/NotoSansSC.ttf \
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf'
  python scripts/build-frontend-cjk-subset.py --source /tmp/NotoSansSC.ttf

Requires fonttools and brotli. The output remains variable (wght 100-900).
"""
import argparse
import os
import subprocess
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, "assets", "font", "noto-sans-sc-cjk-dynamic.woff2")
SCAN_ROOTS = (
    os.path.join(REPO, "frontend-next", "app"),
    os.path.join(REPO, "prompts"),
)
SCAN_EXTENSIONS = {".ts", ".tsx", ".js", ".jsx", ".md", ".css"}
EXTRA = (
    "，。！？；：、“”‘’（）《》〈〉【】「」『』—…·～￥％℃"
    "①②③④⑤⑥⑦⑧⑨⑩ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ"
    "←→↑↓±×÷≈≠≤≥∞∑∏∫√∂∇∈∉⊂⊃⊆⊇∩∪∧∨¬∀∃∴∵"
    "αβγδεζηθικλμνξοπρστυφχψω"
    "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"
)


def gb2312_ideographs():
    chars = set()
    # Rows B0-F7 are GB2312's 6,763 simplified-Chinese ideographs.
    for high in range(0xB0, 0xF8):
        for low in range(0xA1, 0xFF):
            try:
                chars.add(bytes([high, low]).decode("gb2312"))
            except UnicodeDecodeError:
                continue
    return chars


def cjk_chars(text):
    return {
        char
        for char in text
        if "\u2e80" <= char <= "\u2fdf"
        or "\u3000" <= char <= "\u303f"
        or "\u3400" <= char <= "\u9fff"
        or "\uf900" <= char <= "\ufaff"
        or "\uff00" <= char <= "\uffef"
    }


def app_chars():
    chars = set()
    for root in SCAN_ROOTS:
        for current, dirs, files in os.walk(root):
            dirs[:] = [name for name in dirs if name not in {"node_modules", "build", "dist"}]
            for name in files:
                if os.path.splitext(name)[1] not in SCAN_EXTENSIONS:
                    continue
                path = os.path.join(current, name)
                try:
                    with open(path, encoding="utf-8") as handle:
                        chars |= cjk_chars(handle.read())
                except UnicodeDecodeError:
                    continue
    return chars


def subset(source, text, out):
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as handle:
        handle.write(text)
        text_file = handle.name
    try:
        subprocess.run(
            [
                sys.executable,
                "-m",
                "fontTools.subset",
                source,
                f"--text-file={text_file}",
                "--flavor=woff2",
                "--layout-features=default",
                "--name-IDs=1,2,3,4,5,6",
                "--drop-tables+=DSIG",
                f"--output-file={out}",
            ],
            check=True,
        )
    finally:
        os.unlink(text_file)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True, help="upstream NotoSansSC[wght].ttf")
    args = parser.parse_args()
    if not os.path.exists(args.source):
        sys.exit(f"no such font: {args.source}")

    chars = gb2312_ideographs() | set(EXTRA) | app_chars()
    subset(args.source, "".join(sorted(chars)), OUT)
    print(f"{len(chars)} characters -> {os.path.relpath(OUT, REPO)} ({os.path.getsize(OUT) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
