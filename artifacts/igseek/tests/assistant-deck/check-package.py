"""Independent native OOXML roundtrip; pass a browser-downloaded .pptx file."""
import sys, zipfile, re, posixpath
from pathlib import Path
from lxml import etree as ET
from pptx import Presentation
p=Path(sys.argv[1]); z=zipfile.ZipFile(p); assert not z.testzip()
for name in z.namelist():
    tree=ET.fromstring(z.read(name))
    if name.endswith('.rels'):
        root=posixpath.dirname(posixpath.dirname(name))
        for rel in tree:
            tgt=rel.get('Target')
            assert rel.get('TargetMode')!='External' and '://' not in tgt
            assert posixpath.normpath(posixpath.join(root,tgt)) in z.namelist(),(name,tgt)
pr=Presentation(p)
assert len(pr.slides)==2 and pr.slide_width*9==pr.slide_height*16
data=[[(s.name,s.text) for s in slide.shapes if s.has_text_frame] for slide in pr.slides]
assert dict(data[0])['Title']=='Отредактировано <&> 😀',data
assert dict(data[0])['Body']=='Конечное значение',data
assert dict(data[1])['Title']=='Введение' and 'Материал слайда' in dict(data[1])['Body']
assert 'ONLY-VISIBLE' in dict(data[1])['Body']
assert not any(x in str(data) for x in ('DO-NOT-INCLUDE','https://hidden.invalid','COPY-CONTROL'))
pr.slides[0].shapes[2].text='Реальная правка после загрузки'
roundtrip=p.with_suffix('.roundtrip.pptx');pr.save(roundtrip)
assert Presentation(roundtrip).slides[0].shapes[2].text=='Реальная правка после загрузки'
print('OK: ZIP CRC, all XML + internal relationships, 16:9, two exactly ordered slides, native text shapes, no hidden markers, post-download edit/save/reopen.')
