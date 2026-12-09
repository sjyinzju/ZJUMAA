"""Build the two exhibition font cuts from the SIL-licensed Noto Serif SC VF."""
import argparse
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("font", nargs="?", default="C:/Windows/Fonts/NotoSerifSC-VF.ttf")
args = parser.parse_args()
text = (root / "src/copy.ts").read_text(encoding="utf-8")
out = root / "public/fonts"
out.mkdir(parents=True, exist_ok=True)
for weight, label in [(400, "regular"), (700, "bold")]:
    font = TTFont(args.font)
    cutter = subset.Subsetter()
    cutter.populate(text="".join(ch for ch in text if ord(ch) > 127) + " ZJUMAA")
    cutter.subset(font)
    instantiateVariableFont(font, {"wght": weight}, inplace=True)
    font.flavor = "woff2"
    font.save(out / f"museum-{label}.woff2")
