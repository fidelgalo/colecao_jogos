"""Completa lacunas com imagens das lojas, preservando arquivos e índice anteriores."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen
import hashlib, json, re, time
from PIL import Image, ImageOps

root = Path('img_hd')
def source(token):
    kind, value = token[0], token[1:]
    if kind == 'e' and re.fullmatch(r'[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+(?:\.jpg)?', value):
        return 'https://cdn1.epicgames.com/'+value
    if kind == 'v' and re.fullmatch('[a-f0-9]{64}\\.jpg',value):
        return 'https://images.gog-statics.com/'+value
    if kind == 'g' and re.fullmatch('[a-f0-9]{64}',value):
        return 'https://images.gog-statics.com/'+value+'.jpg'
    if kind == 'u' and re.fullmatch(r'[0-9]{1,22}/[a-fA-F0-9]{40,64}',value):
        return 'https://images.steamusercontent.com/ugc/'+value+'/'
    if kind == 'w' and re.fullmatch(r'[a-zA-Z0-9_/-]+\.webp',value):
        return 'https://files.vgtimes.com/gallery/main/'+value
    steam = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/'
    if kind == 's' and re.fullmatch('[0-9]+/(?:[a-f0-9]{40}/)?[a-zA-Z0-9_-]+',value):
        return steam+value+'.jpg'
    if kind == 'c' and value.isdecimal():
        return steam+value+'/library_600x900_2x.jpg'
    raise ValueError('Fonte inválida')

def signature(im):
    pixels=list(im.convert('L').resize((17,10)).getdata())
    return sum((pixels[i]>pixels[i+1])<<i for i in range(169) if i%17!=16)

pages={"91001":"starcraft-2-wings-of-liberty","91002":"hearthstone-heroes-of-warcraft","91003":"world-of-warcraft","91004":"diablo-3","91005":"hyper-scape","91006":"gears-of-war-ultimate-edition","91000010":"fortnite","91000011":"genshin-impact","91000013":"alan-wake-remastered","93000085":"magic-legends","94000116":"counter-strike-global-offensive"}
def candidates(code, directory, tokens, goal):
    if code in pages:
        slug=pages[code]
        try:
            address='https://vgtimes.com/games/'+slug+'/screenshots/'
            with urlopen(address,timeout=12) as response:
                if response.geturl().rstrip('/')!=address.rstrip('/'):return
                html=response.read(3000000).decode('utf-8','ignore')
            for item in list(dict.fromkeys(re.findall(r'https://files\.vgtimes\.com/gallery/main/([a-zA-Z0-9_/-]+\.webp)',html)))[:25]:
                yield 'w'+item
        except (OSError,ValueError):pass
        return
    # Começar pelas imagens da loja, depois consultar a seção de capturas do próprio jogo.
    for line in (sources.get(code, []) if goal else []):
        if not (directory/(line.split('/')[-1]+'.webp')).exists():
            yield 's'+code+'/'+line
    yield from tokens
    if not goal:return
    for page in ([1,2,3] if code=='100' else [3,4,5]):
        try:
            with urlopen('https://steamcommunity.com/app/'+code+'/screenshots/?browsefilter=toprated&p='+str(page),timeout=10) as response:
                html=response.read(3000000).decode('utf-8','ignore')
            for key in dict.fromkeys(re.findall(r'https://images\.steamusercontent\.com/ugc/([0-9]{1,22}/[a-fA-F0-9]{40,64})/',html)):
                yield 'u'+key
        except (OSError,ValueError) as e:
            if getattr(e,'code',0)==429:time.sleep(30)
            break

sources={}
for row in (root/'fontes.tsv').read_text().splitlines():
    app,*pics=row.split()
    sources[app]=pics

def process(line):
    code, count, *tokens = line.split()
    assert re.fullmatch('[1-9][0-9]*',code) and 0<=int(count)<=12
    directory=root/'galeria'/code
    cover=root/'capas'/('extra-'+code+'.jpg')
    existing=list(directory.glob('*.webp'))
    left=min(12-len(existing),int(count)-sum(p.name.startswith('extra-') for p in existing))
    goal=int(tokens.pop()[1:]) if tokens and re.fullmatch('a([1-9]|1[012])',tokens[-1]) else 0
    if goal:left=goal-len(existing)
    if left<=0 and (cover.exists() or not any(t[0] in 'cev' for t in tokens)):return []
    seen=[]
    for path in existing:
        with Image.open(path) as im: seen.append(signature(im))
    added=[]
    tried=set()
    for token in candidates(code,directory,tokens,goal):
        if token in tried:continue
        tried.add(token)
        if token.startswith('u') and left<=0:break
        portrait=token[0] in 'cev'
        if portrait and cover.exists() or not portrait and left<=0:continue
        target=cover if portrait else directory/('extra-'+hashlib.sha256(token.encode()).hexdigest()[:24]+'.webp')
        if target.exists():continue
        try:
            with urlopen(source(token),timeout=12) as r:
                data=r.read(12582912)
            with Image.open(BytesIO(data)) as im:
                if im.format not in ('JPEG','WEBP','PNG') or im.width*im.height>24000000:continue
                if portrait:
                    if im.width<600 or im.height<900 or not .55<im.width/im.height<.81:continue
                    output=ImageOps.fit(im.convert('RGB'),(600,900),method=Image.Resampling.LANCZOS)
                else:
                    if im.width<1280 or im.height<720 or im.width/im.height>2.66:continue
                    sig=signature(im)
                    if any((sig^s).bit_count()<13 for s in seen):continue
                    im.thumbnail((1920,1080))
                    if im.width<1280 or im.height<720:continue
                    output=im.convert('RGB')
                target.parent.mkdir(exist_ok=True)
                output.save(target,quality=91 if portrait else 81,method=2)
                if not portrait:
                    seen.append(sig)
                    left-=1
                added.append(target.relative_to(root).as_posix())
            if left<=0 and (token.startswith('u') or not any(t[0] in 'cev' for t in tokens)):break
        except (OSError,ValueError) as err:
            if getattr(err,'code',0)==429:time.sleep(15)
    return added

if __name__=='__main__':
    index=root/'indice.json'
    files=set(json.loads(index.read_text()))
    lines=(root/'complemento.tsv').read_text().splitlines()
    with ThreadPoolExecutor(6) as pool:
        for additions in pool.map(process,lines):files.update(additions)
    index.write_text(json.dumps(sorted(files),separators=(',',':'))+'\n')
    print(len(files),'arquivos disponíveis')
