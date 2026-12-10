"""Rebuild original vector editorial sketches; no text or answer metadata in assets."""
import json
import hashlib
from pathlib import Path
out=Path('public/art');out.mkdir(parents=True,exist_ok=True)
for old in out.glob('*.svg'): old.unlink()
def asset_id(name): return 'asset-'+hashlib.sha256(name.encode()).hexdigest()[:16]
shapes={
'sun':'<circle cx="120" cy="80" r="34" fill="#e6b849"/>'+''.join(f'<path d="M120 15v15" transform="rotate({a} 120 80)"/>' for a in range(0,360,45)),
'apple':'<path d="M120 49C60 14 57 112 102 132Q120 139 133 131C186 112 178 16 120 49Z" fill="#b94c43"/><path d="M120 49q-8-27 4-35M124 33q18-28 38-9q-10 21-38 9" fill="#6b9153"/>',
'house':'<path d="M60 75h120v65H60Z" fill="#d5b77b"/><path d="M43 77l77-58 77 58Z" fill="#a84e40"/><path d="M102 95h36v45M73 87h20v22H73Z" fill="#698f94"/>',
'pumpkin':'<path d="M120 40q-7-25 12-29"/>'+''.join(f'<ellipse cx="{x}" cy="87" rx="33" ry="48" fill="#dd8c36"/>' for x in [80,105,130,155]),
'watermelon':'<ellipse cx="120" cy="86" rx="78" ry="49" fill="#548757"/>'+''.join(f'<path d="M{x} 42q-25 42 0 88" stroke="#2d613e"/>' for x in [83,118,153]),
'beet':'<path d="M120 53Q70 5 78 22Q100 6 120 53M120 53Q155 2 165 17Q170 40 120 53" fill="#629554"/><path d="M120 145C103 108 65 113 74 75C84 43 159 43 166 75C175 113 130 118 120 145Z" fill="#a25169"/>',
'melon':'<ellipse cx="120" cy="87" rx="76" ry="46" fill="#e4c564"/><path d="M62 65q60-22 116 0M51 88h138M63 111q60 22 114 0" stroke="#c2a453"/>',
'socks':''.join(f'<path d="M{x} 25h30v66l27 19q13 20-8 22H{x-4}q-10-2-4-20Z" fill="#b65b52"/><path d="M{x} 41h30"/>' for x in [65,131]),
'umbrella':'<path d="M120 27Q56 28 35 87Q64 68 90 87Q119 67 150 87Q180 68 205 87Q185 27 120 27" fill="#b75043"/><path d="M120 27v100q0 26-21 7M90 87q2-41 30-60q28 25 30 60" fill="none"/>',
 'towel':'<path d="M73 20h96v120H73Z" fill="#e9dcc0"/><path d="M73 39h96M73 47h96M73 113h96M73 121h96" stroke="#a74b43"/>'+''.join(f'<path d="M{x} 140v9"/>' for x in range(75,170,10)),
'rug':'<path d="M45 32h150v102H45Z" fill="#ad5449"/><path d="M61 46h118v74H61Z" fill="#dfc49a"/><path d="M120 57l36 26-36 26-36-26Z" fill="#9d5949"/>'+''.join(f'<path d="M30 {y}h15m150 0h15"/>' for y in range(40,135,12)),
'sofa':'<rect x="53" y="46" width="134" height="65" rx="15" fill="#799275"/><rect x="37" y="78" width="166" height="48" rx="12" fill="#617d64"/><path d="M60 126v15m120-15v15M120 48v58"/>',
'tea':'<path d="M63 55h106v41q-2 35-53 35q-51-1-53-35Z" fill="#e7cfa6"/><path d="M170 67q48-8 26 32q-10 10-28 2M90 38q-12-11 0-23m28 22q-12-11 0-23m28 22q-12-11 0-23" fill="none"/><ellipse cx="116" cy="55" rx="53" ry="10" fill="#9c643d"/><path d="M47 140h145"/>',
'pencil':'<path d="M48 124L161 22l24 26L71 149Z" fill="#dbb74f"/><path d="M48 124l23 25-35 7Z" fill="#cbb38e"/><path d="M55 132l-19 24 26-7Z" fill="#3e5144"/><path d="M159 24l12-11q8-5 18 7q9 12 3 19l-9 10" fill="#b76258"/>',
'notebook':'<path d="M65 20h115v124H65Z" fill="#79a0a4"/><path d="M82 20v124M101 50h60M101 63h48"/>'+''.join(f'<path d="M58 {y}h17"/>' for y in range(30,140,17)),
'button':'<circle cx="120" cy="82" r="58" fill="#bb6554"/><circle cx="120" cy="82" r="44" fill="none"/>'+''.join(f'<circle cx="{x}" cy="{y}" r="7" fill="#fff6df"/>' for x in [104,136] for y in [66,98]),
'hat':'<ellipse cx="120" cy="117" rx="92" ry="19" fill="#b38c58"/><path d="M68 113l10-70q40-24 84 0l11 70Z" fill="#ceb184"/><path d="M71 88q48 10 98 0v18q-50 13-98-1Z" fill="#a84942"/>',
'dress':'<path d="M99 18q20 13 40 0l20 30-18 17 42 75H57l42-75-18-17Z" fill="#a95751"/><path d="M99 65h42" stroke="#e9d8b8"/>',
'skirt':'<path d="M86 29h68l36 108q-69 29-140 0Z" fill="#7c9691"/><path d="M86 41h68M101 47l-16 94m36-94v104m20-104l15 94"/>',
'shirt':'<path d="M86 25l34 13 34-13 42 34-22 30-21-19v74H87V70L66 89 44 59Z" fill="#eee1bf"/><path d="M120 40v100M86 25l17 30 17-17 18 17 16-30" stroke="#a54e44"/>'+''.join(f'<circle cx="127" cy="{y}" r="2"/>' for y in [70,90,110]),
'fork':'<path d="M95 18v38q0 28 25 28v58m25-124v38q0 28-25 28m0-66v43" fill="none" stroke="#81958e" stroke-width="10"/>',
'plate':'<ellipse cx="120" cy="86" rx="86" ry="56" fill="#f5ebd6"/><ellipse cx="120" cy="86" rx="65" ry="39" fill="none" stroke="#799c99" stroke-width="7"/>',
'train':'<rect x="36" y="49" width="169" height="75" rx="10" fill="#8da393"/><path d="M36 88h169"/><path d="M59 60h26v23H59Zm46 0h26v23h-26Zm46 0h26v23h-26Z" fill="#d7e8e1"/><circle cx="74" cy="128" r="14" fill="#3f554a"/><circle cx="170" cy="128" r="14" fill="#3f554a"/><path d="M25 146h190"/>',
'bike':'<circle cx="59" cy="109" r="34" fill="none"/><circle cx="184" cy="109" r="34" fill="none"/><path d="M59 109l37-59 31 59H59l72-53 53 53-30-80h22M82 47h28" fill="none" stroke="#9f5145" stroke-width="6"/>',
'mirror':'<ellipse cx="120" cy="69" rx="50" ry="53" fill="#bb9866"/><ellipse cx="120" cy="69" rx="39" ry="42" fill="#9fbec0"/><path d="M120 122v22m-29 0h58M97 72l33-35M108 87l33-35" fill="none"/>',
'strawberry':'<path d="M66 61Q120 18 174 61Q173 106 120 144Q65 107 66 61" fill="#bc5548"/><path d="M120 54l-36-23 23 2 13-22 13 22 24-2Z" fill="#5b8750"/>'+''.join(f'<path d="M{x} {y}l2 5" stroke="#e9c38b"/>' for x,y in [(91,72),(120,72),(149,72),(104,96),(136,96),(120,120)]),
'onion':'<path d="M120 142C45 141 56 70 102 55L108 20h24l6 35C185 70 195 142 120 142" fill="#ceab69"/><path d="M110 57q-43 50 0 84m21-84q42 50 0 84M105 145l-8 9m25-9v10m13-10l10 9"/>',
'book':'<path d="M120 46Q78 20 34 32v104q46-14 86 12q40-26 86-12V32q-44-12-86 14Z" fill="#eee0bc"/><path d="M120 46v102M48 55q25-7 58 10M48 80q25-7 58 10m28-25q30-17 58-10m-58 35q30-17 58-10" fill="none"/>',
'key':'<circle cx="92" cy="61" r="35" fill="#d6b465"/><circle cx="92" cy="61" r="14" fill="#fff4df"/><path d="M115 86l58 58 14-14-14-14 10-10-18-18-11 11-27-27" fill="#d6b465"/>',
'mushroom':'<path d="M103 69h34l18 72q-35 12-70 0Z" fill="#e5d7b6"/><path d="M39 79Q59 7 120 19Q181 7 201 79Q120 106 39 79" fill="#a26445"/>',
'chair':'<path d="M77 20h87v70H77Z" fill="#c29b67"/><path d="M69 90h104v19H69Zm10 19-9 39m88-39 9 39M93 33v43m23-43v43m23-43v43"/>',
'clock':'<circle cx="120" cy="80" r="65" fill="#b2604b"/><circle cx="120" cy="80" r="54" fill="#f7edda"/><path d="M120 43v37l29 18M120 30v5m0 90v5M70 80h5m90 0h5"/>',
'balloon':'<ellipse cx="120" cy="62" rx="44" ry="49" fill="#ad5548"/><path d="M120 111l-7 10h14Zm0 10q-20 11 0 20q10 6-3 15" fill="none"/>',
'leaf':'<path d="M52 136Q31 26 192 20Q185 149 52 136" fill="#70915c"/><path d="M45 146L176 37M84 108l-14-43m42 14-8-42m-20 71 50 10m-22-39 52 9" fill="none"/>',
'gift':'<path d="M54 54h132v88H54Z" fill="#83a08a"/><path d="M45 49h150v22H45Z" fill="#98b09a"/><path d="M110 49h20v93h-20Z" fill="#b55e52"/><path d="M120 49Q57 44 83 21Q105 9 120 49Q136 8 158 24Q180 47 120 49" fill="#c36c5d"/>',
'nail':'<path d="M60 27l125 113-13 12L47 40Z" fill="#889c97"/><path d="M38 44l31-31" stroke-width="10"/>',
'spoon':'<ellipse cx="120" cy="47" rx="25" ry="34" fill="#9caaa2"/><path d="M120 81v62" stroke="#81958e" stroke-width="12"/>',
'scissors':'<circle cx="79" cy="116" r="23" fill="#ad6350"/><circle cx="157" cy="116" r="23" fill="#ad6350"/><path d="M92 96l69-78-30 70M145 96L78 18l30 70" fill="#8c9f96"/>',
'comb':'<path d="M42 37h156v24H42Z" fill="#b88358"/>'+''.join(f'<path d="M{x} 61v63" stroke="#b88358" stroke-width="8"/>' for x in range(47,198,13)),
'carrot':'<path d="M86 47q34-18 68 0l-34 105Z" fill="#d88e3c"/><path d="M119 41L98 12m21 29 5-33m-5 33 27-26M92 67h24m21 22h-21"/>',
'pear':'<path d="M103 49C104 12 138 12 139 49C140 75 174 75 174 111C175 156 64 156 65 111C64 76 101 73 103 49" fill="#b9ba62"/><path d="M120 26q-5-19 11-22"/>',
'cucumber':'<ellipse cx="120" cy="83" rx="82" ry="28" transform="rotate(-25 120 83)" fill="#5c8b54"/>'+''.join(f'<path d="M{x} {y}l2 2" stroke="#2d633e"/>' for x,y in [(67,99),(89,73),(101,100),(135,65),(155,80),(175,55)]),
'potato':'<path d="M48 100Q40 51 84 39Q121 11 170 46Q214 72 188 113Q160 152 114 139Q56 150 48 100" fill="#bda57b"/>'+''.join(f'<path d="M{x} {y}l3 2"/>' for x,y in [(77,70),(130,47),(170,83),(106,115),(65,102),(147,118)]),
'snowflake':''.join(f'<path d="M120 22v116m-15-97 15 15 15-15m-30 78 15-15 15 15" transform="rotate({a} 120 80)" fill="none" stroke="#85a8ae" stroke-width="5"/>' for a in [0,60,120])}

def svg(body,view='0 0 240 160'):
 return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}"><g stroke="#485b44" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">{body}</g></svg>\n'
for key,shape in shapes.items(): (out/f'{asset_id(key)}.svg').write_text(svg(shape))

def actor(kind):
 color={'rabbit':'#dfd2b7','fox':'#c47c42','squirrel':'#b67c4e','bear':'#9a7858','hedgehog':'#9c8b70','frog':'#91a06a','owl':'#b8a47a','duck':'#e3ce94','monster':'#93a182','snail':'#bea573','zyuzya':'#b6beba'}.get(kind,'#bba47a')
 ears='<path d="M78 52Q57-3 78 8q18 5 18 39M110 44q1-56 20-36q11 13-3 46" fill="'+color+'"/>' if kind=='rabbit' else '<path d="M70 48L68 16l30 23m18 0 24-23-1 35" fill="'+color+'"/>' if kind in ('fox','squirrel','owl') else '<circle cx="77" cy="41" r="14" fill="'+color+'"/><circle cx="130" cy="41" r="14" fill="'+color+'"/>'
 if kind=='hedgehog': ears='<path d="M49 105L36 89l20-4-10-20 22 2-1-23 22 12 8-22 14 21 21-14 4 25 21 1-10 22 22 13-27 15Z" fill="#6d624e"/>'
 body=f'<ellipse cx="104" cy="112" rx="39" ry="39" fill="{color}"/><ellipse cx="104" cy="62" rx="38" ry="31" fill="{color}"/>'
 face='<circle cx="90" cy="61" r="3" fill="#344735"/><circle cx="119" cy="61" r="3" fill="#344735"/><path d="M100 75q5 6 10 0" fill="none"/>'
 if kind=='zyuzya': body+='<path d="M65 59L104 2l38 57Z" fill="#a65d50"/><path d="M77 73q26 54 54 0q-22 16-54 0Z" fill="#ede6d7"/>'
 if kind=='snail': body='<ellipse cx="109" cy="129" rx="60" ry="20" fill="#97a17b"/><circle cx="87" cy="96" r="40" fill="#bf9c6d"/><path d="M87 71q35 6 11 33q-25 15-28-10q0-12 13-9M145 123V70m-7 4 7-14 9 14" fill="none"/>';face=''
 if kind=='duck': body+='<path d="M132 60l32 10-31 13Z" fill="#d8a34d"/>'
 return ears+body+face
catalog=json.loads(Path('content/catalog.json').read_text())
for q in catalog['questions']:
 if q['round']!=4: continue
 a=q['illustration'];obj=a['object'];person=actor(a['actor']);bg='<path d="M0 220Q160 200 480 220v60H0Z" fill="#e6ddbf" stroke="none"/><path d="M10 15h460" stroke="#b66855" stroke-dasharray="5 10"/>'
 if obj=='bike': scene=f'<g transform="translate(100 98) scale(1.35)">{shapes[obj]}</g><g transform="translate(155 23) scale(.8)">{person}</g>'
 elif obj=='train': scene=f'<g transform="translate(25 30) scale(1.8)">{shapes[obj]}</g><g transform="translate(190 71) scale(.36)">{person}</g>'
 elif obj=='umbrella': scene=f'<g transform="translate(122 66)">{person}</g><g transform="translate(96 0) scale(1.25)">{shapes[obj]}</g>'
 elif obj=='mirror': scene=f'<g transform="translate(50 65)">{person}</g><g transform="translate(220 40) scale(1.2)">{shapes[obj]}</g>'
 elif obj=='book': scene=f'<g transform="translate(125 40) scale(1.15)">{person}</g><g transform="translate(153 140) scale(.7)">{shapes[obj]}</g>'
 elif obj=='gift': scene=f'<g transform="translate(105 45) scale(1.15)">{person}</g><g transform="translate(195 115) scale(.6)">{shapes[obj]}</g>'
 elif obj in ('tea','strawberry','watermelon'): scene=f'<g transform="translate(80 60) scale(1.1)">{person}</g><g transform="translate(196 96) scale(.65)">{shapes[obj]}</g><path d="M170 139l52 10" fill="none"/>'
 else: scene=f'<g transform="translate(90 70)">{person}</g><g transform="translate(230 45)">{shapes[obj]}</g>'
 (out/f'{asset_id("scene-"+q["key"][3:])}.svg').write_text(svg(bg+scene,'0 0 480 280'))
print(f'Created {len(shapes)} object sketches and 22 scene sketches')

for kind in ["hedgehog","fox","squirrel","frog","bear","rabbit","owl","duck","stork","bison"]:
 (out/f"avatar-{kind}.svg").write_text(svg(actor(kind)))
