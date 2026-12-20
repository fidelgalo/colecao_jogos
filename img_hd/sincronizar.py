"""Importa imagens da loja Steam para a pasta img_hd. Não acessa contas de jogadores."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image
from io import BytesIO
import json, os, re, time, urllib.request, urllib.error
root = Path('img_hd')
for name in ['capas','galeria']:
    (root/name).mkdir(exist_ok=True)
index_path = root/'indice.json'
index = set(json.loads(index_path.read_text()) if index_path.exists() else [])
jobs = {}
for line in (root/'fontes.tsv').read_text().splitlines():
    app, *pictures = line.split()
    assert re.fullmatch('[0-9]+',app)
    prefix = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/'+app+'/'
    jobs['capas/'+app+'.jpg']=prefix+'library_600x900_2x.jpg'
    for token in pictures:
        assert re.fullmatch(r'(?:[a-f0-9]{40}/)?[a-zA-Z0-9_-]+',token)
        jobs['galeria/'+app+'/'+token.split('/')[-1]+'.webp']=prefix+token+'.1920x1080.jpg'

def fetch(key):
    target = root/key
    if target.exists(): return key
    cover = key.startswith('capas/')
    for host in ['fastly','akamai']:
        try:
            url = jobs[key].replace('shared.fastly.', 'shared.'+host+'.')
            with urllib.request.urlopen(url, timeout=14) as r:
                data = r.read(12582912)
            with Image.open(BytesIO(data)) as im:
                if im.width*im.height>24000000 or im.format!='JPEG':return
                if cover and im.size!=(600,900):return
                if not cover and (im.width<1280 or im.height<720):return
                im.load()
                if cover:
                    if len(data)>800000:return
                else:
                    buf=BytesIO()
                    im.thumbnail((1920,1080))
                    im.save(buf,'WEBP',quality=81,method=2)
                    data=buf.getvalue()
            target.parent.mkdir(exist_ok=True)
            temp=target.with_suffix('.part')
            temp.write_bytes(data)
            temp.replace(target)
            return key
        except urllib.error.HTTPError as err:
            if err.code==429:time.sleep(20)
            if err.code==404 and cover:return
        except (OSError,ValueError): pass

def sync(batch):
    todo=[k for k in jobs if k.startswith(batch) and k not in index]
    with ThreadPoolExecutor(8) as pool:
        for n,key in enumerate(pool.map(fetch,todo),1):
            if key:index.add(key)
            if n%250==0:print(batch,n,len(todo),len(index),flush=True)
    index_path.write_text(json.dumps(sorted(index),separators=(',',':'))+'\n')
    print(batch,len(index),'arquivos disponíveis',flush=True)

if __name__=='__main__':
    import sys
    sync(sys.argv[1] if len(sys.argv)>1 else '')
