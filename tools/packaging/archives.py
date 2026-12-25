"""Build conventional Unix-mode ZIPs, then reopen and extract only inventoried files."""
import hashlib
import json
from pathlib import Path
import plistlib
import re
import stat
import struct
import sys
import tarfile
import unicodedata
import zipfile

NODE = {
    "arm64": (0x0100000c, "83f766c7d54f39f0f8f99bf6ae4364c1db505399c2fb270155d3d975d2789c37"),
    "x64": (0x01000007, "2e7ddcf69ddc3c213d7bf1e9d01cfa979e8b2d55473968f74c3f2f8d7de987b1")
}
WIN = "48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e"
LICENSE = "0d3371e921ea91519c5fb046f169eb2fb3ac3a9cee53d06a7e87604425dc491b"
TITLE = "Travel Atlas"
CONTENTS = TITLE + ".app/Contents/"
MAC = CONTENTS + "MacOS/"
RES = CONTENTS + "Resources/"


def require(condition, cause):
    if not condition:
        raise ValueError(cause)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def valid(name):
    # ASCII names are identical in legacy ZIP encodings and UTF-8. Python
    # leaves bit 11 clear for them, even when the archive is built on Windows.
    require(name.isascii(), "non-ASCII ZIP path")
    parts = name.removesuffix("/").split("/")
    require(not re.search(r'[\\:<>"|?*\x00-\x1f]', name) and all(
        p and not p.endswith((" ", ".")) and p.casefold() not in
        ("node_modules", "__macosx", "archive", ".ds_store", "profile.json", "location.json", "settings.json", "keys")
        and not p.lower().endswith((".dpapi", ".log", ".map"))
        and not re.fullmatch(r"(aux|prn|con|nul|com\d|lpt\d)(\..*)?", p, re.I)
        for p in parts), "invalid path: "+name)


def regular(path):
    require(stat.S_ISREG(path.lstat().st_mode) and not path.is_symlink() and path.stat().st_nlink == 1,
            "expected regular file "+path.name)
    return path.read_bytes()


def modes(files, executables):
    names = {}
    for name in files:
        valid(name)
        names[name] = stat.S_IFREG | (0o755 if name in executables else 0o644)
        parts = name.split("/")
        for i in range(1, len(parts)):
            names["/".join(parts[:i])+"/"] = stat.S_IFDIR | 0o755
    require(len({unicodedata.normalize("NFC", n.rstrip("/")).casefold() for n in names}) == len(names), "duplicate")
    return names


def write_zip(path, files, executables):
    inventory = {}
    with zipfile.ZipFile(path, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as dest:
        for name, mode in sorted(modes(files, executables).items()):
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (mode << 16) | (16 if name.endswith("/") else 0)
            data = files.get(name, b"")
            inventory[name] = (mode, len(data), sha(data))
            dest.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED if data else zipfile.ZIP_STORED)
    return inventory


def verify_zip(path, inventory, target):
    with zipfile.ZipFile(path) as source:
        rows = source.infolist()
        require(len(rows) == len(inventory) and {r.filename for r in rows} == set(inventory), "missing or extra ZIP entries")
        for row in rows:
            name = row.filename
            valid(name)
            mode, length, digest = inventory[name]
            require(row.orig_filename == name and row.create_system == 3 and row.external_attr >> 16 == mode
                    and row.file_size == length and not row.flag_bits & 1 and not row.extra
                    and (stat.S_ISDIR(mode) if row.is_dir() else stat.S_ISREG(mode)), "ZIP metadata: "+name)
        target.mkdir(parents=True, exist_ok=False)
        for row in rows:
            name = row.filename
            file = target / name
            if row.is_dir():
                file.mkdir()
            else:
                with source.open(row) as src, file.open("xb") as dest:
                    while chunk := src.read(1024 * 1024):
                        dest.write(chunk)
                require(sha(regular(file)) == inventory[name][2], "ZIP hash: "+name)


def check_macho(data, arch):
    cpu, expected = NODE[arch]
    require(sha(data) == expected and struct.unpack_from("<II", data) == (0xfeedfacf, cpu), "Mach-O binary")
    pos = 32
    minimum = signature = None
    for _ in range(struct.unpack_from("<I", data, 16)[0]):
        cmd, size = struct.unpack_from("<II", data, pos)
        if cmd == 0x32:
            platform, minimum = struct.unpack_from("<II", data, pos+8)
            require(platform == 1, "macOS")
        if cmd == 0x1d:
            off, length = struct.unpack_from("<II", data, pos+8)
            signature = data[off:off+length]
        pos += size
    require(minimum == 0xd0500 and signature, "13.5 and LC_CODE_SIGNATURE")
    magic, length, count = struct.unpack_from(">III", signature)
    require(magic == 0xfade0cc0 and length <= len(signature), "SuperBlob")
    slots = dict(struct.iter_unpack(">II", signature[12:12+8*count]))
    require(0 in slots and 0x10000 in slots and b"HX7739G8FX" in signature, "CMS signature missing")
    require(struct.unpack_from(">I", signature, slots[0])[0] == 0xfade0c02
            and struct.unpack_from(">I", signature, slots[0x10000])[0] == 0xfade0b01, "signed slots")
    print("Node", arch, "13.5, CodeDirectory + CMS", expected)


def check_icon(data):
    require(struct.unpack_from(">4sI", data) == (b"icns", len(data)), "icon")
    types = {"icp4":16, "icp5":32, "icp6":64, "ic07":128, "ic08":256, "ic09":512, "ic10":1024,
             "ic11":32, "ic12":64, "ic13":256, "ic14":512}
    pos = 8
    while pos < len(data):
        kind, size = struct.unpack_from(">4sI", data, pos)
        side = types.pop(kind.decode("ascii"))
        require(32 <= size <= len(data)-pos and data[pos+8:pos+16] == b"\x89PNG\r\n\x1a\n" and
                struct.unpack_from(">II", data, pos+24) == (side, side), "PNG dimensions")
        pos += size
    require(not types and pos == len(data), "icon slots")


def plist(release):
    values = dict(CFBundleIdentifier="app.travelatlas.desktop", CFBundleExecutable="launch",
                  CFBundlePackageType="APPL", CFBundleVersion=release, CFBundleShortVersionString=release,
                  CFBundleDisplayName=TITLE, CFBundleName=TITLE, CFBundleIconFile="app.icns",
                  CFBundleInfoDictionaryVersion="6.0", LSMinimumSystemVersion="13.5",
                  NSHighResolutionCapable=True)
    for key in ("DocumentsFolder", "DesktopFolder", "DownloadsFolder", "NetworkVolumes", "RemovableVolumes", "FileProviderDomain"):
        values["NS"+key+"UsageDescription"] = "Travel Atlas reads your travel entries and photos in the folder you choose and saves your changes there."
    data = plistlib.dumps(values)
    require(plistlib.loads(data) == values, "plist")
    return data


def distribution(dist, build):
    manifest = json.loads(regular(dist/"manifest.json"))
    require(manifest["buildId"] == build and manifest["entry"] == "index.html", "build identity")
    rows = manifest["files"]
    for name in ["index.html", "legal/countries.json", "legal/DEMO-NOTICE.md", "legal/NOTICE.md",
                 "legal/PASSPORT-LICENSE.txt", "legal/geo/NOTICE.md", "legal/ui/NOTICE.md",
                 "legal/ui/THIRD-PARTY-NOTICE.txt", "legal/ui/Orbit-OFL.txt",
                 "legal/ui/Pretendard-LICENSE.txt", "legal/ui/Dinggao-UI-LICENSE.txt"]:
        require(name in rows, "required file "+name)
    for name in rows:
        valid(name)
        require(name == "index.html" or name.startswith(("assets/", "legal/")), "unexpected web file")
    files = {}
    for f in dist.rglob("*"):
        require(not f.is_symlink() and not f.is_junction(), "link in dist")
        if f.is_file():
            files[f.relative_to(dist).as_posix()] = regular(f)
    require(set(files) == {"server.mjs", "manifest.json"} | {"web/"+n for n in rows}, "unexpected dist files")
    for name, digest in rows.items():
        require(sha(files["web/"+name]) == digest, name)
    require(all(build.encode() in files[n] for n in ("server.mjs", "web/index.html")), "mixed build")
    require(files["web/legal/countries.json"] == regular(Path("assets/data/countries.json")), "country source")
    return files


def package(stage, cache, version, release, build):
    dist = distribution(Path("dist"), build)
    out = stage/"out"
    out.mkdir()
    base = Path("tools/launcher")
    title = "TravelAtlas-"+release
    windows, mac = {}, {}
    for arch in NODE:
        prefix = "node-v"+version+"-darwin-"+arch
        with tarfile.open(cache/(prefix+".tar.gz"), "r:gz") as tar:
            for name in ["bin/node", "LICENSE"]:
                entry = tar.getmember(prefix+"/"+name)
                require(entry.isfile(), "unexpected tar entry")
                data = tar.extractfile(entry).read()
                if name == "LICENSE":
                    require(sha(data) == LICENSE, "Node license")
                    mac[RES+"Node-LICENSE.txt"] = windows[TITLE+"/Node-LICENSE.txt"] = data
                else:
                    check_macho(data, arch)
                    mac[MAC+"node-"+arch] = data
    windows[TITLE+"/runtime/node.exe"] = regular(cache/"win-x64-node.exe")
    require(sha(windows[TITLE+"/runtime/node.exe"]) == WIN, "win binary")
    exe = regular(stage/"launcher.exe")
    pe = struct.unpack_from("<I", exe, 60)[0]
    require(exe[pe:pe+4] == b"PE\0\0" and struct.unpack_from("<H", exe, pe+24+68)[0] == 2 and
            struct.unpack_from("<H",exe,pe+4)[0] == 0x8664 and build.encode() in exe, "x64 GUI launcher")
    icon = regular(Path("assets/icon/app.ico"))
    reserved, kind, count = struct.unpack_from("<HHH", icon)
    require(reserved == 0 and kind == 1 and count > 0, "ICO header")
    for i in range(count):
        size, offset = struct.unpack_from("<II", icon, 14+16*i)
        require(size > 0 and offset+size <= len(icon) and icon[offset:offset+size] in exe, "launcher icon")
    windows[TITLE+"/"+TITLE+".exe"] = exe
    script = regular(base/"launch").decode().replace("\r\n", "\n").replace("@BUILD@", build).replace("@RELEASE@", release)
    require(script.startswith("#!/bin/sh\n") and "\r" not in script and script.endswith("\n"), "launcher encoding")
    mac[MAC+"launch"] = script.encode()
    mac[RES+"app.icns"] = regular(Path("assets/icon/app.icns"))
    check_icon(mac[RES+"app.icns"])
    mac[CONTENTS+"Info.plist"] = plist(release)
    p = plistlib.loads(mac[CONTENTS+"Info.plist"])
    require(MAC+p["CFBundleExecutable"] in mac and RES+p["CFBundleIconFile"] in mac, "bundle references")
    for suffix, warning in [(".md", "Untested Mac preview"), (".ko.md", "미검증 시험판")]:
        for name in ("Windows Guide", "Mac First Run", "Mac Quick Start"):
            guide = name + suffix
            text = regular(base/guide).decode().replace("@RELEASE@", release)
            require(release in text.splitlines()[0], "guide version")
            if name == "Windows Guide":
                windows[TITLE+"/"+guide] = text.encode()
            else:
                require(warning in text.splitlines()[0], "Mac warning")
                mac[guide] = text.encode()
            if name != "Mac Quick Start":
                (out/guide).write_bytes(text.encode())
    for tag, files, root, suffix, executables in [
        ("Windows", windows, TITLE+"/", "windows-x64", set()),
        ("Mac", mac, RES, "macos-test", {MAC+"launch", MAC+"node-arm64", MAC+"node-x64"})]:
        for name, data in dist.items():
            files[root+"dist/"+name] = data
        rows = {k:dict(bytes=len(v),sha256=sha(v)) for k,v in sorted(files.items())}
        files[root+"package.json"] = (json.dumps(dict(release=release,buildId=build,files=rows),
                                                ensure_ascii=False,indent=2)+"\n").encode()
        output = out/(title+"-"+suffix+".zip")
        index = write_zip(output, files, executables)
        restored = stage/tag
        verify_zip(output, index, restored)
        for name, data in dist.items():
            require(regular(restored/(root+"dist/"+name)) == data, "dist mismatch "+name)
        print(tag, len(index), "entries,", len(files), "files,", output.stat().st_size, "bytes")
    print("Verified dist", len(dist), "files,", sum(map(len,dist.values())), "bytes, server", sha(dist["server.mjs"]))


if __name__ == "__main__":
    package(Path(sys.argv[1]), Path(sys.argv[2]), *sys.argv[3:])
