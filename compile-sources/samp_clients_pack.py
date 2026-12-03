# SPDX-License-Identifier: MPL-2.0
"""Rebuilds samp-clients.xz and samp-clients.json, the SA-MP client versions that go inside the editor (the test of the map
opens the game with the samp.dll of the chosen version, from the editor's own data folder).

The installers are only read, never run: they are NSIS installers whose files are separate LZMA blocks, and the samp.dll of
each one is the block that is a PE file with the entry point of a known SA-MP release.

    python compile-sources/samp_clients_pack.py "D:/path/to/SAMP"

The folder holds 0.3.7/sa-mp-0.3.7-<release>-install.exe and 0.3-DL/sa-mp-0.3.DL-R1-install.exe (see INSTALLERS).
"""
import hashlib
import json
import lzma
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_XZ = os.path.join(HERE, "samp-clients.xz")
OUT_INDEX = os.path.join(HERE, "samp-clients.json")

# version shown by the editor -> (installer, release told by the entry point of its samp.dll)
INSTALLERS = {
    "0.3.7-R1": ("0.3.7/sa-mp-0.3.7-R1-install.exe", "0.3.7-R1"),
    "0.3.7-R2": ("0.3.7/sa-mp-0.3.7-R2-install.exe", "0.3.7-R2"),
    "0.3.7-R3-1": ("0.3.7/sa-mp-0.3.7-R3-1-install.exe", "0.3.7-R3-1"),
    # R4-2 (May 2021) is the later build of R4 (November 2019); the older R4 is left out on purpose
    "0.3.7-R4-2": ("0.3.7/sa-mp-0.3.7-R4-2-install.exe", "0.3.7-R4"),  # same entry point as R4: the editor tells it by its MD5
    "0.3.7-R5": ("0.3.7/sa-mp-0.3.7-R5-1-install.exe", "0.3.7-R5"),
    "0.3.DL-R1": ("0.3-DL/sa-mp-0.3.DL-R1-install.exe", "0.3.DL-R1"),
}
ENTRY = {0x31DF13: "0.3.7-R1", 0x3195DD: "0.3.7-R2", 0xCC490: "0.3.7-R3", 0xCC4D0: "0.3.7-R3-1",
         0xCBCD0: "0.3.7-R4", 0xCBCB0: "0.3.7-R4", 0xCBC90: "0.3.7-R5", 0xFDB60: "0.3.DL-R1"}
FILTERS = [{"id": lzma.FILTER_LZMA2, "preset": 9 | lzma.PRESET_EXTREME, "dict_size": 64 << 20}]  # BCJ made it bigger


def nsis_files(data):
    """Contents of the files of a non-solid NSIS installer (one LZMA block each)."""
    sig = data.find(b"\xef\xbe\xad\xdeNullsoftInst")
    if sig < 4:
        raise ValueError("not an NSIS installer")
    pos, end = sig + 24, sig - 4 + struct.unpack_from("<I", data, sig + 20)[0]
    while pos + 4 <= end:
        head = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        block = data[pos:pos + (head & 0x7FFFFFFF)]
        pos += head & 0x7FFFFFFF
        if not head & 0x80000000:
            yield block
            continue
        # LZMA without its size field: the "alone" format with an unknown size decodes it
        try:
            yield lzma.LZMADecompressor(format=lzma.FORMAT_ALONE).decompress(block[:5] + b"\xff" * 8 + block[5:])
        except lzma.LZMAError:
            continue


def samp_release(data):
    if data[:2] != b"MZ" or len(data) < 4096:
        return None
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe:pe + 4] != b"PE\0\0":
        return None
    return ENTRY.get(struct.unpack_from("<I", data, pe + 40)[0])


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 1
    src = sys.argv[1]
    blob, clients = bytearray(), []
    for version, (rel, release) in INSTALLERS.items():
        with open(os.path.join(src, *rel.split("/")), "rb") as f:
            found = [x for x in nsis_files(f.read()) if samp_release(x) == release]
        if len(found) != 1:
            print("%s: %d samp.dll found in %s" % (version, len(found), rel))
            return 1
        dll = found[0]
        clients.append({"version": version, "label": version, "offset": len(blob), "size": len(dll),
                        "md5": hashlib.md5(dll).hexdigest(), "installer": os.path.basename(rel)})
        blob += dll
        print("%-11s %9d bytes  md5 %s" % (version, len(dll), clients[-1]["md5"]))
    packed = lzma.compress(bytes(blob), format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64, filters=FILTERS)
    with open(OUT_XZ, "wb") as f:
        f.write(packed)
    index = {"format": 1, "file": os.path.basename(OUT_XZ), "size": len(packed), "md5": hashlib.md5(packed).hexdigest(),
             "unpacked": len(blob), "clients": clients}
    with open(OUT_INDEX, "w", encoding="utf-8", newline="\n") as f:
        json.dump(index, f, indent=1)
        f.write("\n")
    print("%d versions: %.2f MB -> %s (%.2f MB)" % (len(clients), len(blob) / 1048576, OUT_XZ, len(packed) / 1048576))
    return 0


if __name__ == "__main__":
    sys.exit(main())
