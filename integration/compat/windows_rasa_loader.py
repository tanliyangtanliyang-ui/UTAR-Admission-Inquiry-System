"""Integration-only Windows archive adapter. Called by the fingerprint-pinned Rasa loader."""
import os
import re
import stat
import ctypes
import math
from pathlib import Path

class UnsafeArchive(ValueError):
    pass

def units(value):
    return len(str(value).encode("utf-16-le", errors="strict")) // 2

def no_reparse(path):
    for p in [path, *path.parents]:
        if os.path.lexists(p):
            s = os.lstat(p)
            if stat.S_ISLNK(s.st_mode) or getattr(s, "st_file_attributes", 0) & 0x400:
                raise UnsafeArchive("Reparse point is unsupported")

def component_limit(root):
    limit = ctypes.c_uint32()
    if not ctypes.windll.kernel32.GetVolumeInformationW(
        str(root.anchor), None, 0, None, ctypes.byref(limit), None, None, 0
    ):
        raise UnsafeArchive("Cannot establish Windows volume limits")
    return limit.value

def validate_members(tar, destination):
    if os.name != "nt":
        raise UnsafeArchive("Windows-only compatibility adapter")
    supplied = Path(destination)
    if not supplied.is_absolute() or str(supplied).startswith("\\\\"):
        raise UnsafeArchive("Ordinary absolute local Windows destination required")
    no_reparse(supplied)
    root = supplied.resolve(strict=True)
    if not root.is_dir() or any(root.iterdir()):
        raise UnsafeArchive("Fresh empty extraction directory required")
    maximum = component_limit(root)
    members = tar.getmembers()
    if len(members) > 20000 or sum(m.size for m in members) > 512 * 1024 * 1024:
        raise UnsafeArchive("Archive resource bounds exceeded")
    seen = {}
    directories = set()
    root_record_seen = False
    if units(root) + 1 > 248:
        raise UnsafeArchive("Destination root exceeds directory path bound")
    for m in members:
        name = m.name
        if not (m.isfile() or m.isdir()) or getattr(m, "sparse", None):
            raise UnsafeArchive("Only ordinary files and directories supported")
        if m.size < 0 or m.size > 256 * 1024 * 1024:
            raise UnsafeArchive("Invalid member size")
        if name == "":
            valid = (
                not root_record_seen and m.isdir() and m.size == 0
                and not m.linkname and m.devmajor == 0 and m.devminor == 0
                and type(m.mode) is int and 0 <= m.mode <= 0o777
                and type(m.uid) is int and m.uid >= 0
                and type(m.gid) is int and m.gid >= 0
                and type(m.mtime) in (int, float) and math.isfinite(m.mtime)
                and 0 <= m.mtime <= 253402300799
                and set(m.pax_headers).issubset({"mtime", "atime", "ctime"})
            )
            if valid:
                try:
                    valid = all(math.isfinite(float(v)) and 0 <= float(v) <= 253402300799 for v in m.pax_headers.values())
                except (TypeError, ValueError, OverflowError):
                    valid = False
            if not valid:
                raise UnsafeArchive("Invalid or duplicate destination-root record")
            root_record_seen = True
            continue
        if m.isdir() and name.endswith("/"):
            name = name[:-1]
        if not name or not name.isascii() or name.startswith("/") or "\\" in name:
            raise UnsafeArchive("Unsupported member path representation")
        parts = name.split("/")
        for part in parts:
            if not part or part in (".", "..") or part.endswith((" ", ".")):
                raise UnsafeArchive("Ambiguous or traversing path")
            if any(ord(c) < 32 or ord(c) == 127 for c in part) or re.search(r'[<>:"|?*]', part):
                raise UnsafeArchive("Invalid Windows name or alternate stream")
            device = part.split(".", 1)[0].upper()
            if device in {"CON", "PRN", "AUX", "NUL", "CLOCK$", "CONIN$", "CONOUT$"} or re.fullmatch(r"(COM|LPT)[0-9]", device):
                raise UnsafeArchive("Reserved Windows device")
            if units(part) > maximum:
                raise UnsafeArchive("Volume component limit exceeded")
        key = "/".join(parts).casefold()
        if key in seen:
            raise UnsafeArchive("Duplicate or case-colliding destination")
        seen[key] = m.isdir()
        candidate = Path(os.path.normpath(os.path.join(str(root), *parts)))
        if os.path.normcase(os.path.commonpath((str(root), str(candidate)))) != os.path.normcase(str(root)):
            raise UnsafeArchive("Destination escapes root")
        no_reparse(candidate)
        if units(candidate) + 1 > 260:
            raise UnsafeArchive("File MAX_PATH including NUL exceeded")
        if m.isdir():
            directories.add(tuple(parts))
        for n in range(1, len(parts)):
            directories.add(tuple(parts[:n]))
    for parts in directories:
        if seen.get("/".join(parts).casefold()) is False:
            raise UnsafeArchive("File/directory conflict")
        if units(root.joinpath(*parts)) + 1 > 248:
            raise UnsafeArchive("Directory Win32 path bound exceeded")
    return root

def extract_windows_archive(tar, destination):
    root = validate_members(tar, destination)
    # Retain TarSafe._safetar_check and CPython's current extraction protections.
    # Never mutate member metadata, disable filters, or use the extended-path prefix.
    tar.extractall(str(root))
