#!/usr/bin/env python3
"""Bundle Greed into single files for static hosting.
dist/index.html  : full page for itch.io / play.uurath.com (zip dist/ or upload this file)
dist/greed-artifact.html : same page without the html/head/body skeleton (for a claude.ai Artifact)
Card data is copied from data/*.csv into the page at build time. Edit the CSVs, not the code."""
import pathlib, re
root = pathlib.Path(__file__).parent
src = (root / 'index.html').read_text()
def inline_script(m):
    js = (root / m.group(1)).read_text().replace('</script', '<\\/script')
    return f'<script>\n{js}\n</script>'
def inline_css(m):
    return '<style>\n' + (root / m.group(1)).read_text() + '\n</style>'
out = re.sub(r'<script src="(src/[^"]+)"></script>', inline_script, src)
out = re.sub(r'<link rel="stylesheet" href="(src/[^"]+)">', inline_css, out)
csv = ''
for name in ['cards', 'encounters', 'monsters']:
    t = (root / 'data' / f'{name}.csv').read_text().replace('</', '<\\/')
    csv += f'<script type="text/csv" id="csv-{name}">\n{t}</script>\n'
# Card art: art/<card or encounter id>.png|.jpg|.webp gets embedded so the single file stays self-contained
import base64, json
art = {}
mime = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif'}
for f in sorted((root / 'art').glob('*')) if (root / 'art').is_dir() else []:
    if f.suffix.lower() in mime:
        art[f.stem] = f'data:{mime[f.suffix.lower()]};base64,' + base64.b64encode(f.read_bytes()).decode()
csv += '<script type="application/json" id="art-map">' + json.dumps(art) + '</script>\n'
out = out.replace('<!--CSV-->', csv)
(root / 'dist').mkdir(exist_ok=True)
(root / 'dist' / 'index.html').write_text(out)
# Artifact variant: drop doctype/html/head/body wrappers, keep title + meta first
frag = re.sub(r'<!doctype html>\s*<html[^>]*>\s*<head>\s*', '', out, flags=re.I)
frag = re.sub(r'<meta charset="utf-8">\s*<meta name="viewport"[^>]*>\s*', '', frag)
frag = re.sub(r'</head>\s*<body>', '', frag).replace('</body>\n</html>', '')
(root / 'dist' / 'greed-artifact.html').write_text(frag)
print('built dist/index.html', len(out) // 1024, 'KB,', len(art), 'art images')
