"""Run with python -I -B tests/core/package.py. No code from ZIPs is executed."""
from pathlib import Path
import importlib.util
import os
import stat
import tempfile
import zipfile

module = importlib.util.spec_from_file_location("archives", Path(__file__).resolve().parents[2]/"tools/packaging/archives.py")
pkg = importlib.util.module_from_spec(module)
module.loader.exec_module(pkg)
assert pkg.TITLE == "Travel Atlas"
assert pkg.MAC == "Travel Atlas.app/Contents/MacOS/"
base = Path(os.environ["LOCALAPPDATA"])/"TravelAtlas/dev/app"
base.mkdir(exist_ok=True, parents=True)
with tempfile.TemporaryDirectory(dir=base) as tmp:
    root = Path(tmp)
    file = pkg.MAC+"launch"
    payload = b"#!/bin/sh\nexit 0\n"
    index = pkg.write_zip(root/"clean.zip", {file:payload}, {file})
    pkg.verify_zip(root/"clean.zip", index, root/"clean")
    for test in ["missing","changed","traversal","symlink","noexec","extra"]:
        path = root/(test+".zip")
        with zipfile.ZipFile(path, "w") as out:
            with zipfile.ZipFile(root/"clean.zip") as source:
                for entry in source.infolist():
                    data = source.read(entry)
                    if entry.filename == file:
                        if test == "missing":
                            continue
                        if test == "changed":
                            data = payload.replace(b"0", b"1")
                        if test == "traversal":
                            entry.filename = "Travel Atlas.app/../../out"
                        if test == "symlink":
                            entry.external_attr = (stat.S_IFLNK | 0o755) << 16
                        if test == "noexec":
                            entry.external_attr = (stat.S_IFREG | 0o644) << 16
                    out.writestr(entry, data)
                if test == "extra":
                    out.writestr("Travel Atlas.app/location.json", b"{}")
        try:
            pkg.verify_zip(path, index, root/test)
        except ValueError as err:
            print("REJECT", test, str(err))
        else:
            raise AssertionError(test)
    for name in ["../extra", "C:/outside", "src\\x", "/abs", ".ds_store","private/keys/foo","a/./b", "test/CON","이름.txt"]:
        try:
            pkg.valid(name)
        except ValueError:
            continue
        raise AssertionError(name)
    print("PASS clean archive, six mutations, nine forbidden paths")
