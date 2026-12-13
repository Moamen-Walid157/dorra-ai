import re
from pathlib import Path

src = Path(r"public/brand/logo.svg")
svg = src.read_text(encoding="utf-8")
ds = re.findall(r'd="([^"]+)"', svg)
vals: list[float] = []
for d in ds:
    vals.extend(float(n) for n in re.findall(r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?", d))

xs = vals[0::2]
ys = vals[1::2]
min_x, max_x = min(xs), max(xs)
min_y, max_y = min(ys), max(ys)
pad = 12
view = (min_x - pad, min_y - pad, (max_x - min_x) + pad * 2, (max_y - min_y) + pad * 2)
print("bbox", min_x, min_y, max_x, max_y)
print("viewBox", view)

svg = re.sub(
    r'viewBox="[^"]+"',
    f'viewBox="{view[0]:.1f} {view[1]:.1f} {view[2]:.1f} {view[3]:.1f}"',
    svg,
    count=1,
)
# ensure logo ink color for light UI
if "fill=" not in svg.split("<g>", 1)[0]:
    svg = svg.replace("<g>", '<g fill="#171b20">', 1)
src.write_text(svg, encoding="utf-8")
print("updated", src)
