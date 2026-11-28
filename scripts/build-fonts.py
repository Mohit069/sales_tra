"""
Builds the static font files used by the web app AND the PDF renderer, so the
on-screen document preview and the downloaded PDF use exactly the same type.

  Jost (UI + document body)  — variable font, instanced to static weights.
                               Jost has no Indian Rupee sign (U+20B9), so the
                               glyph is copied in from Poppins (also OFL).
  Cormorant Garamond         — display serif for titles, instanced to static.

Both are licensed under the SIL Open Font License 1.1 (licences in assets/fonts).
Run once:  python scripts/build-fonts.py <dir-with-source-fonts>
Source files: Jost[wght].ttf, CormorantGaramond[wght].ttf,
              CormorantGaramond-Italic[wght].ttf, Poppins-{Light,Regular,Medium}.ttf
"""
import os
import sys

from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "fonts")
os.makedirs(OUT, exist_ok=True)

RUPEE = 0x20B9
UNICODES = (
    list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)) +
    [0x131, 0x152, 0x153, 0x2C6, 0x2DA, 0x2DC, 0x20AC, RUPEE, 0x2122, 0x2212,
     0x2190, 0x2191, 0x2192, 0x2193, 0x2715, 0x2713] + list(range(0x2000, 0x2070))
)


def set_names(font, family, style):
    name = font["name"]
    full = f"{family} {style}"
    for rec in list(name.names):
        if rec.nameID in (1, 2, 3, 4, 6, 16, 17):
            name.removeNames(nameID=rec.nameID)
    name.setName(family, 1, 3, 1, 0x409)
    name.setName(style, 2, 3, 1, 0x409)
    name.setName(full, 3, 3, 1, 0x409)
    name.setName(full, 4, 3, 1, 0x409)
    name.setName(full.replace(" ", "-"), 6, 3, 1, 0x409)


def add_rupee(dst, donor_path, x_scale=0.94):
    donor = TTFont(donor_path)
    dcmap = donor.getBestCmap()
    src_name = dcmap[RUPEE]
    scale = dst["head"].unitsPerEm / donor["head"].unitsPerEm
    pen = TTGlyphPen(None)
    donor.getGlyphSet()[src_name].draw(TransformPen(pen, (scale * x_scale, 0, 0, scale, 0, 0)))
    glyph = pen.glyph()
    new_name = "uni20B9"
    order = dst.getGlyphOrder()
    if new_name not in order:
        dst.setGlyphOrder(order + [new_name])
    dst["glyf"][new_name] = glyph
    glyph.recalcBounds(dst["glyf"])
    adv, _ = donor["hmtx"][src_name]
    dst["hmtx"][new_name] = (round(adv * scale * x_scale), glyph.xMin if glyph.numberOfContours else 0)
    for table in dst["cmap"].tables:
        if table.isUnicode():
            table.cmap[RUPEE] = new_name
    for tag in ("hdmx", "LTSH", "VDMX"):
        if tag in dst:
            del dst[tag]


def subset(font):
    opts = Options()
    opts.layout_features = ["kern", "liga", "lnum", "tnum", "pnum", "case"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    opts.glyph_names = False
    sub = Subsetter(opts)
    sub.populate(unicodes=UNICODES)
    sub.subset(font)


def build(vf_file, wght, family, style, out_name, rupee_donor=None):
    vf = TTFont(os.path.join(SRC, vf_file))
    font = instantiateVariableFont(vf, {"wght": wght})
    if rupee_donor:
        add_rupee(font, os.path.join(SRC, rupee_donor))
    subset(font)
    set_names(font, family, style)
    font["OS/2"].usWeightClass = wght
    path = os.path.join(OUT, out_name)
    font.save(path)
    check = TTFont(path)
    assert RUPEE in check.getBestCmap(), f"{out_name} lacks the rupee sign"
    print(f"{out_name:24s} {os.path.getsize(path):>8,d} bytes")


build("Jost[wght].ttf", 300, "Jost", "Light", "Jost-300.ttf", "Poppins-Light.ttf")
build("Jost[wght].ttf", 400, "Jost", "Regular", "Jost-400.ttf", "Poppins-Light.ttf")
build("Jost[wght].ttf", 500, "Jost", "Medium", "Jost-500.ttf", "Poppins-Regular.ttf")
build("Jost[wght].ttf", 600, "Jost", "SemiBold", "Jost-600.ttf", "Poppins-Medium.ttf")
build("CormorantGaramond[wght].ttf", 500, "Cormorant Garamond", "Medium", "Cormorant-500.ttf")
build("CormorantGaramond[wght].ttf", 600, "Cormorant Garamond", "SemiBold", "Cormorant-600.ttf")
build("CormorantGaramond-Italic[wght].ttf", 500, "Cormorant Garamond", "Medium Italic", "Cormorant-500i.ttf")
