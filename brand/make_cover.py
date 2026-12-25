"""Draws site/og.png (the share image), 1200 x 630. Run: python3 brand/make_cover.py
Some sites show only the top 58% (y 0 to 365) with an icon over its bottom left corner, so the logo, the headline, the button and
the cursor stay between y 30 and 335; the agents and the website below them are extra."""
import io, pathlib, math, random
from PIL import Image
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent
mark = (R/"brand/v2/original/mark.svg").read_text()
btn = (R/"site/button/connect-agent-amber-pill-large.svg").read_text().replace('width="174" height="52"','width="420" height="125"')
fonts = (R/"site/fonts").as_uri()
random.seed(7)
W,H,cx,cy = 1200,630,600,256
BW,BH = 420,125
rays="".join(f'<line x1="{cx+math.cos(a)*r1:.0f}" y1="{cy+math.sin(a)*r1*.42:.0f}" x2="{cx+math.cos(a)*r2:.0f}" y2="{cy+math.sin(a)*r2*.42:.0f}" stroke="#ffb000" stroke-width="3" stroke-linecap="round" opacity="{random.uniform(.25,.75):.2f}"/>'
  for i in range(30) for a in [i*math.tau/30+random.uniform(-.05,.05)] for r1 in [random.uniform(275,305)] for r2 in [r1+random.uniform(18,50)] if math.sin(a)>-.35)
rings="".join(f'<rect x="{cx-BW/2-d}" y="{cy-BH/2-d}" width="{BW+2*d}" height="{BH+2*d}" rx="{BH/2+d}" fill="none" stroke="#ffb000" stroke-width="2" opacity="{o}"/>' for d,o in [(11,.5),(24,.22)])
def agent(x,y,shape,s=1):
    f='fill="#222a26" stroke="#ffb000" stroke-width="2.5"'
    body={"c":f'<circle r="38" {f}/>',"s":f'<rect x="-36" y="-36" width="72" height="72" rx="20" {f}/>',"h":f'<path d="M0-42L37-21V21L0 42L-37 21V-21Z" {f}/>'}[shape]
    return f'<g transform="translate({x} {y}) scale({s})">{body}<rect x="-13" y="-9" width="7" height="17" rx="3.5" fill="#fff8e8"/><rect x="7" y="-9" width="7" height="17" rx="3.5" fill="#fff8e8"/></g>'
def spark(x,y,s): return f'<path transform="translate({x} {y}) scale({s})" d="M0-14Q2-2 14 0Q2 2 0 14Q-2 2-14 0Q-2-2 0-14Z" fill="#fff8e8"/>'
page=f'''<!doctype html><meta charset=utf-8><style>
@font-face{{font-family:DM;src:url({fonts}/dmsans.e0f7dcb94b.woff2);font-weight:100 1000}}
@font-face{{font-family:AP;src:url({fonts}/anonymouspro-regular.27b0cdf3a6.woff2)}}
body{{margin:0;width:{W}px;height:{H}px;overflow:hidden;background:radial-gradient(54% 66% at 50% 42%,rgba(255,176,0,.30),rgba(255,176,0,.07) 55%,transparent 78%),#1a201d;font-family:DM;color:#fff8e8;position:relative}}
div,svg.a{{position:absolute}}h1{{position:absolute;top:64px;left:0;right:0;z-index:2;text-align:center;margin:0;font-size:78px;font-weight:750;letter-spacing:-.045em}}
.brand{{top:26px;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:14px;font-size:27px;letter-spacing:-.025em}}.brand svg{{width:52px;height:auto}}
.sub{{bottom:38px;left:0;right:0;text-align:center;font:26px AP;color:#cbbd9c}}</style>
<svg class=a width={W} height={H} viewBox="0 0 {W} {H}">{rays}{rings}
<g fill="none" stroke="#c98a00" stroke-width="3"><path d="M206 420C206 340 300 340 378 274"/><path d="M336 412C336 360 420 380 436 331"/><path d="M466 426C466 390 496 380 500 331"/><path d="M864 413C864 350 736 390 724 331"/></g>
{agent(206,466,"h",1.08)}{agent(336,466,"c",1.25)}{agent(466,466,"s",1.08)}
<g transform="translate(864 466) scale(1.25)" fill="#222a26" stroke="#ffb000" stroke-width="2.2"><rect x="-55" y="-42" width="110" height="84" rx="12"/><path d="M-55-20H55"/><path d="M-18 2h36l-5 28h-26zM-9 2v-4a9 9 0 0 1 18 0v4" fill="none" stroke="#fff8e8" stroke-width="3"/></g>
{spark(270,196,1.2)}{spark(962,206,.9)}{spark(1000,420,.8)}</svg>
<div class=brand>{mark}<span><b>xAgent</b>Connect</span></div><h1>Bring your own agent.</h1>
<div style="left:{cx-BW/2}px;top:{cy-BH/2}px;width:{BW}px;height:{BH}px;filter:drop-shadow(0 0 34px rgba(255,176,0,.65)) drop-shadow(0 16px 24px rgba(0,0,0,.45))">{btn}</div>
<svg class=a style="left:756px;top:252px" width=80 height=91 viewBox="0 0 150 170"><g stroke="#fff8e8" stroke-width="5" stroke-linecap="round"><path d="M14 30L2 20M34 16L32 1M10 52L-4 54" transform="translate(8 2)"/></g>
<path transform="translate(30 34) scale(1.15)" d="M0 0V92L24 70L40 108L60 99L44 63H76Z" fill="#fff8e8" stroke="#171d1a" stroke-width="5" stroke-linejoin="round"/></svg>
<div class=sub>One button on a website. You approve every reply and action.</div>'''
p_=R/"site/.cover.html"; p_.write_text(page)
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome",args=["--allow-file-access-from-files"]); pg=b.new_page(viewport={"width":W,"height":H},device_scale_factor=2)
    pg.goto(p_.as_uri()); pg.evaluate("document.fonts.ready"); shot=pg.screenshot(); b.close()
p_.unlink()
o=Image.open(io.BytesIO(shot)).convert("RGB").resize((W,H),Image.LANCZOS)
o.quantize(256,dither=Image.Dither.FLOYDSTEINBERG).save(R/"site/og.png",optimize=True)
