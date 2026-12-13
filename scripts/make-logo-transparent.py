from pathlib import Path

from PIL import Image

src = Path(r"C:\Users\hp\.cursor\projects\c-Users-hp-Desktop-Dorra-ai\assets\image-3bc4dd59-d3f5-4b4e-aab0-d23725e79e43.png")
out = Path(r"c:\Users\hp\Desktop\Dorra ai\public\brand\logo.png")

img = Image.open(src).convert("RGBA")
pixels = img.load()
width, height = img.size


def is_background(r: int, g: int, b: int, a: int) -> bool:
    if a < 8:
        return True
    brightness = (r + g + b) / 3
    if brightness >= 205:
        return True
    if r >= 175 and g >= 185 and b >= 195:
        return True
    if abs(r - g) < 28 and abs(g - b) < 40 and brightness >= 165:
        return True
    return False


for y in range(height):
    for x in range(width):
        r, g, b, a = pixels[x, y]
        if is_background(r, g, b, a):
            pixels[x, y] = (0, 0, 0, 0)
        else:
            pixels[x, y] = (17, 27, 32, 255)

bbox = img.getbbox()
if bbox:
    img = img.crop(bbox)

pad = 8
canvas = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
canvas.paste(img, (pad, pad), img)
out.parent.mkdir(parents=True, exist_ok=True)
canvas.save(out, "PNG")
print(f"saved {out} size={canvas.size}")
