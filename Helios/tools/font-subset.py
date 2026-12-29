"""Rebuild the optional fallback for systems without an installed Chinese font."""
from pathlib import Path
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
path = sys.argv[1] if len(sys.argv)>1 else '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
font = TTFont(path,fontNumber=2)
strings = ''.join(p.read_text() for p in [*root.glob('src/**/*.js'),root/'public/index.html',root/'public/style.css',root/'tools/album.html',root/'tools/album.mjs'])
options = subset.Options()
options.name_IDs = [0,1,2,3,4,5,6,13,14,16,17]
options.layout_features = []
subsetter = subset.Subsetter(options=options)
subsetter.populate(text=''.join(sorted({c for c in strings if ord(c)>255})))
subsetter.subset(font)
family = 'Helios SC'
names = {1:family,2:'Regular',3:family+' 07',4:family+' Regular',6:'HeliosSC-Regular',16:family,17:'Regular'}
for name in font['name'].names:
    if name.nameID in names:
        name.string = names[name.nameID].encode(name.getEncoding())
if 'CFF ' in font:
    cff=font['CFF '].cff
    cff.fontNames[0]='HeliosSC-Regular'
    cff.topDictIndex[0].FamilyName=family
    cff.topDictIndex[0].FullName=family+' Regular'
font.flavor='woff2'
font.save(root/'public/assets/helios-sc.woff2')
print('Subset glyphs',len(font.getGlyphOrder()))
