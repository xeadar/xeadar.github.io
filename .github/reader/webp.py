import shutil
import sys
from pathlib import Path
from PIL import Image

source, target = map(Path, sys.argv[1:])
with Image.open(source) as original:
    original.save(target, "WEBP", quality=90, method=6, icc_profile=original.info.get("icc_profile", b""))
    with Image.open(target) as result:
        assert result.size == original.size and result.format == "WEBP"
if target.stat().st_size >= source.stat().st_size:
    shutil.copyfile(source, target)
