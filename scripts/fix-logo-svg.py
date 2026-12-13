from pathlib import Path

src = Path(r"data/Dorra Logo.svg")
out = Path(r"public/brand/logo.svg")
svg = src.read_text(encoding="utf-8")
svg = svg.replace('viewBox="0 0 1366 768"', 'viewBox="40 120 1260 520"')
svg = svg.replace("<g>", '<g fill="#171b20">', 1)
# second group (mark) also needs fill
svg = svg.replace("<g>\n    <path d=\"M108.8", '<g fill="#171b20">\n    <path d="M108.8', 1)
out.write_text(svg, encoding="utf-8")
print(out.read_text(encoding="utf-8").splitlines()[1])
