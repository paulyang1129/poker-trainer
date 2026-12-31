# Draws the app icons and the link-preview image in public/ (Pillow needed: pip install pillow).
# Run: python3 scripts/dev/make-images.py
from PIL import Image, ImageDraw, ImageFont
import os
import pathlib
root=str(pathlib.Path(__file__).resolve().parents[2]/'public')
os.makedirs(root, exist_ok=True)
def font(size, bold=True):
    for p in [str(pathlib.Path(__file__).resolve().parents[2])+'/src/assets/fonts/barlow-condensed-800.woff2','/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf']:
        try: return ImageFont.truetype(p, size)
        except Exception as e: pass
    return ImageFont.load_default()
def _bez(p0,p1,p2,p3,n=24):
    return [((1-t)**3*p0[0]+3*(1-t)**2*t*p1[0]+3*(1-t)*t*t*p2[0]+t**3*p3[0],(1-t)**3*p0[1]+3*(1-t)**2*t*p1[1]+3*(1-t)*t*t*p2[1]+t**3*p3[1]) for t in [i/n for i in range(1,n+1)]]
SPADE=[(13,1)]
for seg in [((9,7),(2,10),(2,16.5)),((2,20.6),(5.4,23),(8.6,23)),((10.2,23),(11.5,22.4),(12.2,21.6))]:
    SPADE+= _bez(SPADE[-1],*seg)
SPADE+=[(10.5,27),(15.5,27),(13.8,21.6)]
for seg in [((14.5,22.4),(15.8,23),(17.4,23)),((20.6,23),(24,20.6),(24,16.5)),((24,10),(17,7),(13,1))]:
    SPADE+= _bez(SPADE[-1],*seg)
def spade(d, cx, cy, s, fill):
    k=s/26.0
    d.polygon([(cx+(x-13)*k, cy+(y-14)*k) for x,y in SPADE], fill=fill)
RED=(224,49,43); BG=(20,20,22); PANEL=(28,28,31); GOLD=(242,193,78)
def icon(size, pad=0.18, round_=True):
    im=Image.new('RGBA',(size,size),(0,0,0,0)); d=ImageDraw.Draw(im)
    if round_: d.rounded_rectangle([0,0,size-1,size-1], radius=int(size*0.2), fill=BG)
    else: d.rectangle([0,0,size,size], fill=BG)
    spade(d, size/2, size/2, size*(1-2*pad)*0.93, RED)
    return im
for n in [192,512]:
    icon(n).save(f'{root}/icon-{n}.png')
icon(512, pad=0.26, round_=False).save(f'{root}/icon-maskable-512.png')
icon(180, round_=False).save(f'{root}/apple-touch-icon.png')
# OG image 1200x630
og=Image.new('RGB',(1200,630),BG); d=ImageDraw.Draw(og)
d.rectangle([0,0,1200,90], fill=(11,11,12)); d.rectangle([0,88,1200,92], fill=(90,20,16))
spade(d, 600, 205, 170, RED)
t=font(120); s=font(44)
def center(text,f,y,fill):
    w=d.textlength(text,font=f); d.text(((1200-w)/2,y),text,font=f,fill=fill)
center('POKER TRAINER', t, 315, (255,255,255))
center('Practice spots, play bots, host a private table', s, 460, (200,200,206))
center('Play chips only', s, 525, GOLD)
og.save(f'{root}/og-image.png', optimize=True)
print('ok')
