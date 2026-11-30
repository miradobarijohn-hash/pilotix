"""Génère l'identité visuelle Pilotix dans public/ (SVG, PNG, ICO, GIF, manifeste).

Prérequis : google-chrome (rendu SVG → PNG), Pillow et fontTools ; npm install fait (police Pacifico).
Usage : python scripts/generer_identite.py
"""
import json, math, subprocess, sys, tempfile
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from PIL import Image, ImageDraw

FRONT = Path(__file__).resolve().parents[1]
OUT = FRONT / "public"
WORK = Path(tempfile.mkdtemp())
FONT = FRONT / "node_modules/@fontsource/pacifico/files/pacifico-latin-400-normal.woff"

GRAD = ('<linearGradient id="pg" x1="8" y1="58" x2="56" y2="6" gradientUnits="userSpaceOnUse">'
        '<stop offset="0" stop-color="#22D3EE"/><stop offset=".55" stop-color="#7C3AED"/><stop offset="1" stop-color="#D946EF"/></linearGradient>')
MARK = ('<path d="M18 56V27a17 17 0 1 1 17 17h-5" fill="none" stroke="url(#pg)" stroke-width="8.5" stroke-linecap="round"/>'
        '<path d="M30.5 33.5 41 20.5" stroke="url(#pg)" stroke-width="4.6" stroke-linecap="round"/>'
        '<path d="M33.5 19.5h8.5v8.5" fill="none" stroke="url(#pg)" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>')
BG = "#0B1020"


def svg(view: str, body: str, w=None, h=None, extra_defs="") -> str:
    size = f' width="{w}" height="{h}"' if w else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}"{size}><defs>{GRAD}{extra_defs}</defs>{body}</svg>\n'


def wordmark() -> tuple[str, float]:
    font = TTFont(FONT)
    gs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm
    x, parts = 0.0, []
    for ch in "Pilotix":
        name = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[name].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
        parts.append(pen.getCommands())
        x += gs[name].width
    return " ".join(parts), x / upm, upm


mark_svg = svg("0 0 64 64", MARK)
icon_svg = svg("0 0 64 64", f'<rect width="64" height="64" rx="14" fill="{BG}"/><g transform="translate(5.5 5.5) scale(.83)">{MARK}</g>')
path, width_em, upm = wordmark()
# Mot-symbole : hauteur de capitale ~ 0.7 em ; on place le texte à droite du symbole.
s = 40 / upm  # 40 px par em
wm_w = width_em * 40
full_w = 64 + 12 + wm_w + 16
wgrad = ('<linearGradient id="wg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7C3AED"/>'
         '<stop offset=".6" stop-color="#6D5CF6"/><stop offset="1" stop-color="#22D3EE"/></linearGradient>')
full_body = f'{MARK}<g transform="translate(76 46) scale({s:.5f})"><path d="{path}" fill="url(#wg)"/></g>'
full_svg = svg(f"0 0 {full_w:.1f} 64", full_body, extra_defs=wgrad)
# Version claire du texte pour fond sombre (le dégradé reste lisible ; on éclaircit le violet).
wgrad_dark = wgrad.replace("#7C3AED", "#C4B5FD").replace('id="wg"', 'id="wg"')
full_dark_svg = svg(f"0 0 {full_w:.1f} 64", full_body, extra_defs=wgrad_dark)

loader_svg = svg("0 0 64 64", (
    '<circle cx="32" cy="32" r="29" fill="none" stroke="#7C3AED" stroke-opacity=".12" stroke-width="3"/>'
    '<circle cx="32" cy="32" r="29" fill="none" stroke="url(#pg)" stroke-width="3" stroke-linecap="round" stroke-dasharray="46 136">'
    '<animateTransform attributeName="transform" type="rotate" from="0 32 32" to="360 32 32" dur="1.1s" repeatCount="indefinite"/></circle>'
    f'<g transform="translate(14.4 14.4) scale(.55)">{MARK}'
    '<animate attributeName="opacity" values="1;.55;1" dur="1.6s" repeatCount="indefinite"/></g>'))

files = {"logo.svg": mark_svg, "favicon.svg": icon_svg, "logo-full.svg": full_svg, "logo-full-dark.svg": full_dark_svg,
         "loader.svg": loader_svg}
for name, content in files.items():
    (OUT / name).write_text(content, encoding="utf-8")


def shot(svg_file: str, w: int, h: int, out: Path, bg: str | None = None, pad: float = 0) -> None:
    style = f"background:{bg};" if bg else "background:transparent;"
    html = WORK / "shot.html"
    inner = f'<img src="file://{OUT / svg_file}" style="width:{w - 2 * pad}px;height:{h - 2 * pad}px;margin:{pad}px;display:block">'
    html.write_text(f'<html><body style="margin:0;{style}">{inner}</body></html>')
    subprocess.run(["google-chrome", "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
                    "--default-background-color=00000000", f"--screenshot={out}", f"--window-size={w},{h}", str(html)],
                   check=True, capture_output=True)


shot("logo.svg", 512, 512, OUT / "logo.png")
shot("favicon.svg", 512, 512, OUT / "icon-512.png")
shot("favicon.svg", 192, 192, OUT / "icon-192.png")
shot("logo.svg", 180, 180, OUT / "apple-touch-icon.png", bg=BG, pad=18)
fh = 160
shot("logo-full.svg", round(full_w / 64 * fh), fh, OUT / "logo-full.png")
shot("logo-full-dark.svg", round(full_w / 64 * fh), fh, OUT / "logo-full-dark.png")

# favicon.ico multi-tailles à partir du rendu 512.
ico_src = Image.open(OUT / "icon-512.png").convert("RGBA")
ico_src.save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])

# Image de partage (Open Graph) 1200x630.
og = WORK / "og.html"
og.write_text(f'''<html><body style="margin:0;width:1200px;height:630px;background:{BG};display:flex;align-items:center;justify-content:center;
font-family:sans-serif;position:relative;overflow:hidden">
<div style="position:absolute;inset:-200px;background:radial-gradient(circle at 25% 30%,#7C3AED55,transparent 45%),radial-gradient(circle at 80% 75%,#22D3EE40,transparent 45%)"></div>
<div style="position:relative;text-align:center"><img src="file://{OUT / 'logo-full-dark.svg'}" style="height:150px">
<div style="color:#CBD5E1;font-size:34px;margin-top:28px;letter-spacing:.5px">Pilotage commercial et prospection assistée par l'IA</div></div></body></html>''')
subprocess.run(["google-chrome", "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
                f"--screenshot={OUT / 'og-image.png'}", "--window-size=1200,630", str(og)], check=True, capture_output=True)

# GIF de chargement (fond clair et fond sombre) : anneau dégradé qui tourne + symbole qui respire.
def loader_gif(bg_hex: str, out: Path) -> None:
    S, n, size = 4, 30, 96
    big = size * S
    mark = Image.open(OUT / "logo.png").convert("RGBA").resize((int(big * .52),) * 2, Image.LANCZOS)
    bg = tuple(int(bg_hex[i:i + 2], 16) for i in (1, 3, 5))
    stops = [(0x22, 0xD3, 0xEE), (0x7C, 0x3A, 0xED), (0xD9, 0x46, 0xEF)]

    def col(t):
        a, b, u = (stops[0], stops[1], t / .55) if t < .55 else (stops[1], stops[2], (t - .55) / .45)
        return tuple(round(a[i] + (b[i] - a[i]) * u) for i in range(3))

    frames = []
    for k in range(n):
        im = Image.new("RGB", (big, big), bg)
        d = ImageDraw.Draw(im)
        r, w = big * .44, big * .05
        box = [big / 2 - r, big / 2 - r, big / 2 + r, big / 2 + r]
        track = tuple(round(bg[i] * .85 + 0x7C * .15 * (1 if i == 0 else 1)) for i in range(3))
        d.arc(box, 0, 360, fill=track, width=int(w))
        start = 360 * k / n
        for j in range(24):  # arc dégradé de 110°
            a0 = start + j * 110 / 24
            d.arc(box, a0, a0 + 110 / 24 + 1, fill=col(j / 23), width=int(w))
        alpha = .6 + .4 * (0.5 + 0.5 * math.cos(2 * math.pi * k / n))
        m = mark.copy()
        m.putalpha(m.getchannel("A").point(lambda v: int(v * alpha)))
        im.paste(m, ((big - m.width) // 2, (big - m.height) // 2), m)
        frames.append(im.resize((size, size), Image.LANCZOS).convert("P", palette=Image.ADAPTIVE, colors=128))
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=40, loop=0, optimize=True, disposal=2)


loader_gif("#FFFFFF", OUT / "loader.gif")
loader_gif(BG, OUT / "loader-dark.gif")

manifest = {"name": "Pilotix — pilotage commercial", "short_name": "Pilotix", "lang": "fr", "start_url": "/", "display": "standalone",
            "background_color": BG, "theme_color": "#6D28D9",
            "icons": [{"src": "/icon-192.png", "sizes": "192x192", "type": "image/png"},
                      {"src": "/icon-512.png", "sizes": "512x512", "type": "image/png"},
                      {"src": "/favicon.svg", "sizes": "any", "type": "image/svg+xml"}]}
(OUT / "manifest.webmanifest").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
print("ok", sorted(p.name for p in OUT.iterdir()))
