#!/usr/bin/env python3
"""Draws site/og.png (1200 x 630) with the mark and the scene of the home page (diagrams.py, site/style.css), agents on the
left and websites on the right, and site/favicon.ico. Run only when the design changes; the results are checked in.
Needs playwright with Chrome, and Pillow: python3 brand/make_social.py"""
import io, pathlib, sys

sys.dont_write_bytecode = True
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from PIL import Image
from playwright.sync_api import sync_playwright
from diagrams import HEADLINE, SUBLINE, door_scene

SITE = ROOT / "site"
mark = (ROOT / "brand/v2/original/mark.svg").read_text(encoding="utf-8")
PAGE = f"""<!doctype html><html lang="en"><meta charset="utf-8"><base href="{SITE.as_uri()}/"><link rel="stylesheet" href="style.css">
<style>body{{width:1200px;height:630px;overflow:hidden;background:radial-gradient(38% 60% at 74% 48%,rgba(255,176,0,.13),transparent 75%),var(--bg);display:grid;grid-template-columns:560px 530px;align-items:center;padding-left:72px;box-sizing:border-box}}
.id{{display:flex;align-items:center;gap:20px;font-size:40px;letter-spacing:-.025em;color:var(--ink);margin-bottom:64px}}.id svg{{width:92px;height:auto}}
h1{{font-size:74px!important;line-height:1.02;letter-spacing:-.045em;margin:0;-webkit-text-fill-color:var(--ink)!important;background:none!important}}
p{{font:400 29px var(--mono);color:var(--muted);margin:44px 0 0}}.doorart figcaption{{display:none}}.doorart svg{{width:530px;max-width:none}}.diagram .cap{{font-size:22px}}</style>
<div><div class="id">{mark}<span class="wordmark"><b>xAgent</b>Connect</span></div><h1>{HEADLINE}</h1><p>{SUBLINE}</p></div>{door_scene()}</html>"""

tmp = SITE / ".social.html"
try:
    tmp.write_text(PAGE, encoding="utf-8")
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1200, "height": 630}, color_scheme="dark", reduced_motion="reduce")
        page.goto(tmp.as_uri())
        page.evaluate("document.fonts.ready")
        shot = page.screenshot()
        page.set_viewport_size({"width": 256, "height": 256})
        page.goto("about:blank")
        page.set_content(f'<style>body{{margin:0}}svg{{display:block;width:256px;height:256px}}</style>{(SITE / "favicon.svg").read_text(encoding="utf-8")}')
        icon = page.screenshot(omit_background=True)
        browser.close()
finally:
    tmp.unlink(missing_ok=True)
Image.open(io.BytesIO(shot)).convert("RGB").quantize(128, dither=Image.Dither.FLOYDSTEINBERG).save(SITE / "og.png", optimize=True)
Image.open(io.BytesIO(icon)).convert("RGBA").save(SITE / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print((SITE / "og.png").stat().st_size, (SITE / "favicon.ico").stat().st_size)
