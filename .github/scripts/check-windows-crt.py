"""Reject dynamic Visual C++ CRT imports in a shipped Windows executable."""

import argparse
import bisect
import re
import struct
from pathlib import Path


# Inspect both ordinary and delay-loaded PE import directories. Windows system
# DLLs and WebView2 are intentionally not covered by this CRT check.
def imported_dlls(image):
    def u16(offset):
        return struct.unpack_from('<H', image, offset)[0]

    def u32(offset):
        return struct.unpack_from('<I', image, offset)[0]

    pe = u32(0x3c)
    if image[:2] != b'MZ' or image[pe:pe + 4] != b'PE\0\0':
        raise ValueError('not a PE executable')
    optional = pe + 24
    # The release workflow only ships x64 Windows PE32+.
    if u16(pe + 4) != 0x8664 or u16(optional) != 0x20b:
        raise ValueError('expected an x64 PE32+ executable')
    section_table = optional + u16(pe + 20)
    sections = []
    for i in range(u16(pe + 6)):
        section = section_table + i * 40
        rva, size, offset = struct.unpack_from('<III', image, section + 12)
        if size:
            sections.append((rva, size, offset))
    sections.sort()
    bases = [s[0] for s in sections]

    def locate(rva, length):
        index = bisect.bisect_right(bases, rva) - 1
        if index < 0:
            raise ValueError(f'unmapped RVA {rva:#x}')
        base, size, offset = sections[index]
        if rva - base + length > size or offset + size > len(image):
            raise ValueError(f'invalid PE section for RVA {rva:#x}')
        return offset + rva - base, offset + size

    directories = optional + 112
    directory_count = u32(optional + 108)
    for index, stride, name_offset in ((1, 20, 12), (13, 32, 4)):
        if index >= directory_count:
            continue
        start, size = struct.unpack_from('<II', image, directories + index * 8)
        if not start and not size:
            continue
        for displacement in range(0, size - stride + 1, stride):
            offset, _ = locate(start + displacement, stride)
            if not any(image[offset:offset + stride]):
                break
            if index == 13 and u32(offset) != 1:
                raise ValueError('unsupported delay import descriptor')
            name, end = locate(u32(offset + name_offset), 1)
            yield image[name:image.index(b'\0', name, end)].decode('ascii')
        else:
            raise ValueError('unterminated PE import directory')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path)
    exe = parser.parse_args().exe
    try:
        dlls = set(imported_dlls(exe.read_bytes()))
        if not dlls:
            raise ValueError('no DLL imports found')
    except (OSError, ValueError, struct.error) as error:
        parser.exit(1, f'{exe}: {error}\n')
    crt = sorted(dll for dll in dlls if re.match(
        r'^(?:vcruntime|msvcp|msvcr|concrt|ucrtbase|api-ms-win-crt-).*\.dll$',
        dll, re.IGNORECASE))
    if crt:
        parser.exit(1, f'{exe}: dynamic MSVC CRT imports: {", ".join(crt)}\n')
    print(f'{exe}: no dynamic MSVC CRT imports ({len(dlls)} DLLs checked)')


if __name__ == '__main__':
    main()
