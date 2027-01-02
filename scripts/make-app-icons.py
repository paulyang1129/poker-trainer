"""Draws the app's icon and splash screens for the iOS and Android projects
from the site's spade mark (public/favicon.svg): a red spade on the lobby's
charcoal. Placeholder art until Paul has a designed icon; then replace the
files, or run `npx @capacitor/assets generate` with assets/icon.png and
assets/splash.png on his own computer (docs/mobile.md).

Run: python3 scripts/make-app-icons.py   (needs Pillow)
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG = (0x14, 0x14, 0x16)      # --page-bg
RED = (0xe0, 0x31, 0x2b)     # the favicon's spade

def bez(p0, p1, p2, p3, n=40):
    out = []
    for i in range(1, n + 1):
        t = i / n
        a = (1 - t) ** 3; b = 3 * (1 - t) ** 2 * t; c = 3 * (1 - t) * t ** 2; d = t ** 3
        out.append((a*p0[0]+b*p1[0]+c*p2[0]+d*p3[0], a*p0[1]+b*p1[1]+c*p2[1]+d*p3[1]))
    return out

# favicon.svg's path, in absolute points (its 26 x 26 box, spade 2..24 wide, 1..27 tall).
def spade_points():
    pts = [(13, 1)]
    pts += bez((13, 1), (9, 7), (2, 10), (2, 16.5))
    pts += bez((2, 16.5), (2, 20.6), (5.4, 23), (8.6, 23))
    pts += bez((8.6, 23), (10.2, 23), (11.5, 22.4), (12.2, 21.6))
    pts += [(10.5, 27), (15.5, 27), (13.8, 21.6)]
    pts += bez((13.8, 21.6), (14.5, 22.4), (15.8, 23), (17.4, 23))
    pts += bez((17.4, 23), (20.6, 23), (24, 20.6), (24, 16.5))
    pts += bez((24, 16.5), (24, 10), (17, 7), (13, 1))
    return pts

def draw(w, h, spade_h, bg=BG, ss=4):
    """A w x h image with the spade centred, spade_h pixels tall (bg None: transparent)."""
    W, H = w * ss, h * ss
    img = Image.new('RGBA', (W, H), (*bg, 255) if bg else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = spade_h * ss / 26.0            # the mark is 26 tall (1..27)
    ox = W / 2 - 13 * s; oy = H / 2 - 14 * s
    d.polygon([(ox + x * s, oy + y * s) for x, y in spade_points()], fill=(*RED, 255))
    return img.resize((w, h), Image.LANCZOS)

def save(img, path, rgb=False):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    (img.convert('RGB') if rgb else img).save(full, optimize=True)

def rounded(img):
    m = Image.new('L', img.size, 0)
    ImageDraw.Draw(m).ellipse((0, 0, img.size[0] - 1, img.size[1] - 1), fill=255)
    out = Image.new('RGBA', img.size, (0, 0, 0, 0)); out.paste(img, (0, 0), m)
    return out

# Source files for @capacitor/assets (Paul's own computer, later).
save(draw(1024, 1024, 620), 'assets/icon.png', rgb=True)
save(draw(2732, 2732, 360), 'assets/splash.png', rgb=True)

# iOS: one 1024 icon (no transparency, iOS rounds it), the splash image set.
save(draw(1024, 1024, 620), 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', rgb=True)
for name in ('splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'):
    save(draw(2732, 2732, 360), f'ios/App/App/Assets.xcassets/Splash.imageset/{name}', rgb=True)

# Android: launcher icons per density, the adaptive icon's foreground (108dp,
# spade inside the 66dp safe zone) on the charcoal background colour, splashes.
dens = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for k, f in dens.items():
    n = round(48 * f)
    save(draw(n, n, n * 0.6), f'android/app/src/main/res/mipmap-{k}/ic_launcher.png')
    save(rounded(draw(n, n, n * 0.56)), f'android/app/src/main/res/mipmap-{k}/ic_launcher_round.png')
    fg = round(108 * f)
    save(draw(fg, fg, fg * 0.42, bg=None), f'android/app/src/main/res/mipmap-{k}/ic_launcher_foreground.png')
    pw, ph = {'mdpi': (320, 480), 'hdpi': (480, 800), 'xhdpi': (720, 1280), 'xxhdpi': (960, 1600), 'xxxhdpi': (1280, 1920)}[k]
    save(draw(pw, ph, min(pw, ph) * 0.22), f'android/app/src/main/res/drawable-port-{k}/splash.png', rgb=True)
    save(draw(ph, pw, min(pw, ph) * 0.22), f'android/app/src/main/res/drawable-land-{k}/splash.png', rgb=True)
save(draw(480, 320, 80), 'android/app/src/main/res/drawable/splash.png', rgb=True)
print('icons and splashes written')
