"""Disable just the yt-dlp extractor that ships embedded API credentials."""

import re
import sysconfig
from pathlib import Path


path = Path(sysconfig.get_path('purelib')) / 'yt_dlp/extractor/shahid.py'
source = path.read_text()
source, keys = re.subn(r'^    _AWS_API_KEY = .*\n|^ +\x27(?:access_key|secret_key)\x27: .*\n', '', source, flags=re.M)
source, calls = re.subn(
    r'^(    def _call_api\([^\n]*\):\n)(?:        [^\n]*\n)+',
    r'\1        raise ExtractorError("Shahid is disabled: this extractor requires embedded credentials", expected=True)\n',
    source, flags=re.M,
)
if keys != 3 or calls != 1:
    raise ValueError('Recheck Shahid credential removal for this yt-dlp release')
path.write_text(source)
