from pathlib import Path
import base64
r=Path(__file__).resolve().parent
assets=(r/'MAP_IMG.js').read_text()+'\n'+(r/'ANIMALS_IMG.js').read_text()+'\n'+(r/'FLOWERBED_IMG.js').read_text()+'\n'+(r/'ROSTER_IMG.js').read_text()+'\n'+(r/'GARMENTS_IMG.js').read_text()+'\n'+(r/'HEADGEAR_IMG.js').read_text()+'\n'+(r/'LOGO_IMG.js').read_text()
icon=base64.b64encode((r/'assets/favicon-32.png').read_bytes()).decode()
meta=f'''<meta name="description" content="이장님이 되어 주민의 의뢰를 해결하고, 코인으로 캐릭터를 꾸미는 코딩 마을 게임"><meta name="theme-color" content="#426b54"><link rel="icon" type="image/png" sizes="32x32" href="data:image/png;base64,{icon}"><link rel="apple-touch-icon" href="assets/apple-touch-icon.png"><meta property="og:type" content="website"><meta property="og:locale" content="ko_KR"><meta property="og:site_name" content="차곡차곡, 코딩마을"><meta property="og:title" content="차곡차곡, 코딩마을"><meta property="og:description" content="탐험하고, 문제를 해결하고, 나와 주민들을 꾸며요."><meta property="og:image" content="assets/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="차곡차곡, 코딩마을 — 코딩으로 함께 채우는 우리 마을"><meta property="og:url" content="./"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="차곡차곡, 코딩마을"><meta name="twitter:image" content="assets/og.png">'''
h='<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>차곡차곡, 코딩마을</title>'+meta+'<style>'+(r/'style.css').read_text()+'</style></head><body><div id="app"></div><script>'+assets+'</script>'
for f in ['engine.js','board-engine.js','help.js','village.js','explore.js']:h+='<script>'+(r/f).read_text()+'</script>'
h+='</body></html>'
(r/'index.html').write_text(h)
