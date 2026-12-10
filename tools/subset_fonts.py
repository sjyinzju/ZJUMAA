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
sources = [root / path for path in (
    "index.html", "src/portal/routes.ts", "src/documents/about.ts", "src/exhibition/copy.ts",
)]
sources.extend((root / "src/exhibition/quiz").glob("*.ts"))
text = "".join(source.read_text(encoding="utf-8") for source in sources)
codepoints = set(range(32, 127)) | {ord(char) for char in text if ord(char) >= 127}
out = root / "src/fonts"
out.mkdir(parents=True, exist_ok=True)
for weight, label in [(400, "regular"), (700, "bold")]:
    font = TTFont(args.font)
    cutter = subset.Subsetter()
    cutter.populate(unicodes=codepoints)
    cutter.subset(font)
    instantiateVariableFont(font, {"wght": weight}, inplace=True)
    font.flavor = "woff2"
    font.save(out / f"museum-{label}.woff2")
