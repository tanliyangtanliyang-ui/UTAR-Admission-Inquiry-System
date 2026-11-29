"""Prepare converter-compatible TZif v1 input from trusted IANA TZif v2 data.

Only UTC/Asia/Kuala_Lumpur, whose current/future rules are fixed, are supported.
No offset constants are substituted. The TZif type records come from IANA.
This script writes ignored local input files and never connects to MySQL.
"""
import hashlib
import json
from pathlib import Path
import struct
from datetime import datetime
from zoneinfo import ZoneInfo
import tzdata

target = Path(__file__).resolve().parents[1] / 'database' / 'local' / 'zoneinfo-compatible'
target.mkdir(exist_ok=True)
results = []
for name in ('UTC', 'Asia/Kuala_Lumpur'):
    source = Path(tzdata.__file__).parent / 'zoneinfo' / name
    original = source.read_bytes()
    def header(at):
        assert original[at:at + 4] == b'TZif'
        return struct.unpack('>6l', original[at + 20:at + 44])
    gmt, std, leap, count, types, chars = header(0)
    start = 0
    width = 4
    if original[4:5] in (b'2', b'3', b'4'):
        start = 44 + count * 5 + types * 6 + chars + leap * 8 + std + gmt
        gmt, std, leap, count, types, chars = header(start)
        width = 8
    assert leap == 0, 'Only POSIX timezone data is permitted'
    at = start + 44
    times = struct.unpack('>' + ('q' if width == 8 else 'l') * count, original[at:at + count * width])
    at += count * width
    indices = original[at:at + count]
    at += count
    type_records = original[at:at + types * 6]
    at += types * 6
    abbreviations = original[at:at + chars]
    # The minimum project scope is 2026. Retain every source transition that the
    # installed converter's 32-bit TZif reader can represent, without changing it.
    kept = [(time, index) for time, index in zip(times, indices) if -(2**31) <= time < 2**31]
    blob = b'TZif\0' + b'\0' * 15 + struct.pack('>6l', 0, 0, 0, len(kept), types, chars)
    blob += b''.join(struct.pack('>l', time) for time, _ in kept)
    blob += bytes(index for _, index in kept) + type_records + abbreviations
    output = target / name.replace('/', '_')
    output.write_bytes(blob)
    with source.open('rb') as stream:
        reference = ZoneInfo.from_file(stream)
    with output.open('rb') as stream:
        compatible = ZoneInfo.from_file(stream)
    for year in (2025, 2026, 2027, 2037):
        for month in (1, 6, 12):
            assert datetime(year, month, 1, tzinfo=reference).utcoffset() == datetime(year, month, 1, tzinfo=compatible).utcoffset()
    results.append({'name': name, 'file': str(output), 'ianaVersion': tzdata.IANA_VERSION,
                    'sourceSha256': hashlib.sha256(original).hexdigest(),
                    'compatibleSha256': hashlib.sha256(blob).hexdigest(),
                    'expected2026Offset': int(datetime(2026, 1, 1, tzinfo=reference).utcoffset().total_seconds())})
print(json.dumps(results))
