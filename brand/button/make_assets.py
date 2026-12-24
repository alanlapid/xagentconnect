#!/usr/bin/env python3
"""Draws the downloadable button images into files/: the words "Connect Agent" as outlines, nothing else. SVG in every
colour, shape and size; PNG at 2x. Run only when the design changes; the results are checked in.
Needs fontTools with brotli, and rsvg-convert."""
import json, pathlib, shutil, subprocess
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "files"
shutil.rmtree(OUT, ignore_errors=True)
OUT.mkdir()
font = instantiateVariableFont(TTFont(HERE.parent.parent / "site/fonts/dmsans.e0f7dcb94b.woff2"), {"wght": 600, "opsz": 16})
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()

def outline(text, size, x, baseline):
    scale, out = size / font["head"].unitsPerEm, []
    for ch in text:
        pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        glyphs[cmap[ord(ch)]].draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
        out.append(pen.getCommands())
        x += (glyphs[cmap[ord(ch)]].width * scale) - .01 * size
    return "".join(out), x

for color, c in json.loads((HERE / "colors.json").read_text(encoding="utf-8")).items():
    for shape in ("rounded", "pill", "square"):
        for size, (h, fs) in {"small": (40, 14), "medium": (44, 16), "large": (52, 18)}.items():
            d, end = outline("Connect Agent", fs, 1.25 * fs, h / 2 + fs * .35)
            w, r = round(end + 1.25 * fs), {"rounded": 9.5, "pill": (h - 1) / 2, "square": 0}[shape]
            bg = "none" if c["bg"] == "transparent" else c["bg"]
            f = OUT / f"connect-agent-{color}-{shape}-{size}.svg"
            f.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="Connect Agent">'
                         f'<rect x=".5" y=".5" width="{w - 1}" height="{h - 1}" rx="{r:g}" fill="{bg}" stroke="{c["line"]}"/><path fill="{c["ink"]}" d="{d}"/></svg>\n', encoding="utf-8")
            subprocess.run(["rsvg-convert", "-z", "2", str(f), "-o", str(f.with_name(f"{f.stem}@2x.png"))], check=True)
