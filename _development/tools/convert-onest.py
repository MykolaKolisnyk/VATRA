"""Convert the existing Onest variable font without subsetting or changing its design."""
import json
import sys
from pathlib import Path
from fontTools.ttLib import TTFont

source, target = map(Path, sys.argv[1:])
with TTFont(source, recalcTimestamp=False) as original:
    original.flavor = "woff2"
    original.save(target)
with TTFont(source) as original, TTFont(target) as compressed:
    assert compressed.flavor == "woff2"
    assert original.getGlyphOrder() == compressed.getGlyphOrder()
    assert original.getBestCmap() == compressed.getBestCmap()
    assert original["hmtx"].metrics == compressed["hmtx"].metrics
    assert "fvar" in original and "fvar" in compressed
    def axes(font):
        return [(a.axisTag, a.minValue, a.defaultValue, a.maxValue, a.flags, a.axisNameID)
                for a in font["fvar"].axes]
    assert axes(original) == axes(compressed)
    assert set(original.keys()) == set(compressed.keys())
    if "gvar" in original:
        assert set(original["gvar"].variations) == set(compressed["gvar"].variations)
    assert source.stat().st_size > target.stat().st_size
print(json.dumps({"originalBytes": source.stat().st_size,
                  "woff2Bytes": target.stat().st_size,
                  "savedBytes": source.stat().st_size - target.stat().st_size}))
