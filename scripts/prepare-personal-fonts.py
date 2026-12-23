"""Build offline UI fonts from the user's existing Iosevka collection.

Requires fonttools[woff]. Source path is supplied explicitly; no network access.
"""
import argparse
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

parser = argparse.ArgumentParser()
parser.add_argument("source", type=Path)
parser.add_argument("--output", type=Path, default=Path("public/fonts"))
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
for source, index, name in [
    ("Regular", 3, "IosevkaExtended"),
    ("SemiBold", 3, "IosevkaExtended-SemiBold"),
    ("Bold", 3, "IosevkaExtended-Bold"),
    ("Regular", 4, "IosevkaTermExtended"),
]:
    font = TTFont(args.source / f"Iosevka-{source}.ttc", fontNumber=index)
    options = subset.Options()
    options.flavor = "woff2"
    options.name_IDs = ["*"]
    options.name_legacy = True
    options.name_languages = ["*"]
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=list(range(0x250)) + list(range(0x2000, 0x2070)) + list(range(0x2190, 0x2200)) + [0x20AC])
    sub.subset(font)
    font.flavor = "woff2"
    target = args.output / f"{name}.woff2"
    font.save(target)
    print(f"{target}: {target.stat().st_size} bytes")
