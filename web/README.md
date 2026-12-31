# cpp-mentor web (phase 0: compile spike)

Runs a real Clang/LLD (WebAssembly) in the browser: type C or C++, press Run, see the
output. No server executes student code and nothing leaves the student's computer.

## Run locally

```bash
cd web
./fetch-compiler.sh                 # downloads ~95 MB of compiler binaries (not stored in git)
python3 -m http.server 8000         # then open http://localhost:8000 in Chrome
```

The binaries must be served over HTTP (not `file://`).

## What is in here

| Path | What |
|------|------|
| `playground.html`, `playground.js` | Free editor: stdin, Run, output (our code) |
| `index.html`, `learn.html`, `js/` | Home (level, streak, quests, 90-day map, backup) and practice pages with hidden tests |
| `content/` | Curriculum and exercises (copied from the repo root) |
| `tests/` | Node unit tests: `node --test web/tests` |
| `engine/`, `shared.js` | Vendored from [cppstudio-io/wasm-clang-runtime](https://github.com/cppstudio-io/wasm-clang-runtime) (Apache 2.0) |
| `memfs` | In-memory filesystem, built from that project's `src/memfs/memfs.c` with wasi-sdk 33 |
| `vendor-licenses/` | Licenses and NOTICE for the vendored code |

## Known limits (matter for teaching)

- **No segfaults.** WebAssembly allows reading address 0, so `*nullptr` prints garbage or `0`
  instead of crashing. Pointer-crash lessons need the native Python tool or a sanitizer.
- Infinite loops are stopped after about 10 seconds.
- Threads, file I/O beyond memory, and networking are not available.
- First load downloads about 20-95 MB (then cached by the browser).

## Learning site

- `index.html` home (map, streak, quests, review-due), `learn.html` topics/exercises, `settings.html` and `parent.html` for the parent report, `playground.html` free coding.
- Content is generated: edit `content_src/topics/*.json` (project days are declared in `content_src/projects.json`), then `python3 tools/verify_content.py content_src/topics/*.json && python3 tools/build_content.py`.
- "Ask the teacher" uses the student's own free Gemini key, stored only in that browser (`js/teacher.js`).
- Parent report: see `../worker/README.md`. It stays off until `REPORT_API` in `js/config.js` is set.
- Tests: `node --test web/tests worker/test`.
- Limits: no segfaults, threads, exceptions (try/throw) or real file I/O in the browser compiler. `patch-sysroot.py` swaps the stub iostream for the real one (run by `fetch-compiler.sh`). Very long sessions may need a page reload.
