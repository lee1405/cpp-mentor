#!/usr/bin/env python3
"""Replace the teaching-stub <iostream> in sysroot22.tar with the real libc++ one.

The stub lacks getline, operator>>(string), boolalpha, setw, ignore, fail, ...
which real C++ lessons need. The real implementation is already in libc++.a.
Idempotent.
"""
import io, sys, tarfile

NAME = "include/wasm32-wasip1/noeh/c++/v1/iostream"
REAL = b'''// real libc++ <iostream> (replaces the teaching stub)
#ifndef _LIBCPP_IOSTREAM
#define _LIBCPP_IOSTREAM
#include <__config>
#include <ios>
#include <istream>
#include <ostream>
#include <streambuf>
#include <string>
_LIBCPP_BEGIN_NAMESPACE_STD
extern _LIBCPP_EXPORTED_FROM_ABI istream cin;
extern _LIBCPP_EXPORTED_FROM_ABI ostream cout;
extern _LIBCPP_EXPORTED_FROM_ABI ostream cerr;
extern _LIBCPP_EXPORTED_FROM_ABI ostream clog;
_LIBCPP_END_NAMESPACE_STD
#endif
'''

path = sys.argv[1] if len(sys.argv) > 1 else "sysroot22.tar"
with tarfile.open(path) as t:
    members = [(m, t.extractfile(m).read() if m.isfile() else None) for m in t.getmembers()]
if any(m.name.lstrip("./") == NAME and d == REAL for m, d in members):
    print("sysroot already patched"); sys.exit(0)
out = io.BytesIO()
with tarfile.open(fileobj=out, mode="w", format=tarfile.USTAR_FORMAT) as t:
    for m, d in members:
        if m.name.lstrip("./") == NAME:
            m.size = len(REAL); d = REAL
        t.addfile(m, io.BytesIO(d) if d is not None else None)
open(path, "wb").write(out.getvalue())
print("patched", path)
