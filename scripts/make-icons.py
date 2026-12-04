"""
Draws the app icon, Android adaptive icon, splash and favicon from the monogram in src/config/brand.ts.
Run after changing the brand:  python3 scripts/make-icons.py   (needs: pip install pillow, and npm install done)
"""
import glob, os, re, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
brand = open(os.path.join(ROOT, 'src', 'config', 'brand.ts'), encoding='utf8').read()
TEXT = re.search(r"\bmonogram:\s*'([^']+)'", brand).group(1)
fonts = glob.glob(os.path.join(ROOT, 'node_modules', '@expo-google-fonts', 'rozha-one', '**', '*.ttf'), recursive=True)
if not fonts:
    sys.exit('Rozha One font not found: run npm install first')
FONT = fonts[0]
OUT = os.path.join(ROOT, 'assets')
MAROON = (107, 15, 46, 255); GOLD = (242, 169, 0, 255); CLEAR = (0, 0, 0, 0); WHITE = (255, 255, 255, 255)

def mark(size, bg, fg, scale, ring=False, rr=0.36):
    im = Image.new('RGBA', (size, size), bg)
    d = ImageDraw.Draw(im)
    # one letter looks small next to two: grow it a bit
    f = ImageFont.truetype(FONT, int(size * scale * (1.3 if len(TEXT) == 1 else 1)))
    box = d.textbbox((0, 0), TEXT, font=f)
    w, h = box[2] - box[0], box[3] - box[1]
    x = (size - w) / 2 - box[0]; y = (size - h) / 2 - box[1]
    if ring:
        r = size * rr; c = size / 2; t = max(2, int(size * 0.018))
        d.ellipse([c - r, c - r, c + r, c + r], outline=fg, width=t)
    d.text((x, y), TEXT, font=f, fill=fg)
    return im

mark(1024, MAROON, GOLD, 0.40, ring=True).convert('RGB').save(f'{OUT}/icon.png')                  # iOS / store icon
mark(512, CLEAR, GOLD, 0.24, ring=True, rr=0.29).save(f'{OUT}/android-icon-foreground.png')       # inside the safe zone
Image.new('RGBA', (512, 512), MAROON).save(f'{OUT}/android-icon-background.png')
mark(432, CLEAR, WHITE, 0.24, ring=True, rr=0.29).save(f'{OUT}/android-icon-monochrome.png')      # Android 13 themed icon
mark(1024, CLEAR, GOLD, 0.34, ring=True).save(f'{OUT}/splash-icon.png')                           # on the maroon splash
mark(48, MAROON, GOLD, 0.42).save(f'{OUT}/favicon.png')
print('icons drawn for', repr(TEXT))
