"""Verify lesson content with a real compiler.

Usage: python tools/verify_content.py content_src/topics/*.json
Checks (per topic file):
  - schema: required keys, quiz answer index in range
  - predict[]: code compiles and its real stdout equals `output`
  - bug: buggy `code` either fails to compile (compile_error=true) or outputs something
    different from `expected_output`; `fixed_code` outputs exactly `expected_output`
  - exercises[]: reference_solution passes every test; an empty program must not pass
  - runnable code must be browser-safe (no files, threads, system, time, rand)
Exit code 1 if anything fails.
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

FORBIDDEN = re.compile(r'\b(fopen|freopen|ifstream|ofstream|fstream|pthread_\w*|system|srand|rand|time|getenv)\s*\(|'
                       r'std::thread|<thread>|<mutex>|<atomic>|<chrono>|<random>|<fstream>|<pthread.h>')
TOPIC_KEYS = {'id', 'hook', 'lesson', 'quiz'}
IDS_SEEN: set[str] = set()


def build(src: str, lang: str, tmp: Path, name: str) -> tuple[bool, str, Path]:
    ext = 'c' if lang == 'c' else 'cpp'
    f = tmp / f'{name}.{ext}'
    f.write_text(src)
    exe = tmp / name
    cc = ['gcc', '-std=c11'] if lang == 'c' else ['g++', '-std=c++17']
    p = subprocess.run(cc + ['-Wall', str(f), '-o', str(exe), '-lm'], capture_output=True, text=True)
    return p.returncode == 0, p.stderr, exe


def run(exe: Path, stdin: str = '') -> tuple[int, str]:
    try:
        p = subprocess.run([str(exe)], input=stdin, capture_output=True, text=True, timeout=10)
        return p.returncode, p.stdout
    except subprocess.TimeoutExpired:
        return -1, '<timeout>'


def check_topic(path: Path) -> list[str]:
    errs: list[str] = []
    try:
        t = json.loads(path.read_text())
    except Exception as e:  # noqa: BLE001
        return [f'invalid JSON: {e}']
    missing = TOPIC_KEYS - t.keys()
    if missing:
        errs.append(f'missing keys {sorted(missing)}')
    if t.get('id') != path.stem:
        errs.append(f'id {t.get("id")!r} does not match filename')
    for i, q in enumerate(t.get('quiz', [])):
        if not (isinstance(q.get('options'), list) and len(q['options']) >= 3 and 0 <= q.get('answer', -1) < len(q['options'])
                and q.get('q') and q.get('why')):
            errs.append(f'quiz[{i}] malformed (need q, >=3 options, answer index, why)')
    if len(t.get('quiz', [])) < 3:
        errs.append('need at least 3 quiz questions')
    for i, s in enumerate(t.get('lesson', [])):
        if not s.get('heading') or not s.get('text'):
            errs.append(f'lesson[{i}] needs heading and text')
    if not t.get('lesson'):
        errs.append('lesson is empty')

    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)

        def runnable(code: str, label: str) -> bool:
            if FORBIDDEN.search(code):
                errs.append(f'{label}: uses a feature that does not work in the browser compiler')
                return False
            return True

        for i, p in enumerate(t.get('predict', [])):
            lab = f'predict[{i}]'
            if not runnable(p.get('code', ''), lab):
                continue
            ok, log, exe = build(p['code'], p['language'], tmp, f'p{i}')
            if not ok:
                errs.append(f'{lab}: does not compile: {log[:200]}')
                continue
            _, out = run(exe, p.get('input', ''))
            if out.strip() != p['output'].strip():
                errs.append(f'{lab}: real output {out.strip()!r} != claimed {p["output"].strip()!r}')
            if not p['output'].strip():
                errs.append(f'{lab}: empty output is a boring puzzle')

        b = t.get('bug')
        if b:
            for k in ('title', 'symptom', 'explanation', 'code', 'fixed_code', 'expected_output', 'language'):
                if not b.get(k):
                    errs.append(f'bug.{k} missing')
            if not errs and runnable(b['code'], 'bug.code') and runnable(b['fixed_code'], 'bug.fixed_code'):
                ok, log, exe = build(b['code'], b['language'], tmp, 'bug')
                if b.get('compile_error'):
                    if ok:
                        errs.append('bug: marked compile_error but compiles')
                elif not ok:
                    errs.append(f'bug: buggy code should compile (or set compile_error): {log[:200]}')
                else:
                    _, out = run(exe, b.get('input', ''))
                    if out.strip() == b['expected_output'].strip():
                        errs.append('bug: buggy code already gives the expected output (not a bug)')
                ok, log, exe = build(b['fixed_code'], b['language'], tmp, 'fix')
                if not ok:
                    errs.append(f'bug.fixed_code does not compile: {log[:200]}')
                else:
                    _, out = run(exe, b.get('input', ''))
                    if out.strip() != b['expected_output'].strip():
                        errs.append(f'bug.fixed_code output {out.strip()!r} != expected {b["expected_output"].strip()!r}')

        for i, ex in enumerate(t.get('exercises', [])):
            lab = f'exercises[{i}] {ex.get("id")}'
            gaps = [k for k in ('id', 'title', 'language', 'prompt', 'starter', 'hints', 'tests', 'reference_solution') if not ex.get(k)]
            if gaps:
                errs.append(f'{lab}: missing {gaps}')
                continue
            if ex['id'] in IDS_SEEN:
                errs.append(f'{lab}: duplicate exercise id')
            IDS_SEEN.add(ex['id'])
            if len(ex['hints']) != 3:
                errs.append(f'{lab}: need exactly 3 hints (nudge, stronger, near-answer)')
            if len(ex['tests']) < 3:
                errs.append(f'{lab}: need at least 3 tests (include an edge case)')
            if not runnable(ex['reference_solution'], lab):
                continue
            ok, log, exe = build(ex['reference_solution'], ex['language'], tmp, f'e{i}')
            if not ok:
                errs.append(f'{lab}: reference solution does not compile: {log[:200]}')
                continue
            for tc in ex['tests']:
                _, out = run(exe, tc.get('input', ''))
                if out.strip() != tc['expected'].strip():
                    errs.append(f'{lab}: test {tc["name"]!r} real {out.strip()!r} != expected {tc["expected"].strip()!r}')
            _, _, empty = build('int main(void){return 0;}', 'c', tmp, 'empty')
            if all(run(empty, tc.get('input', ''))[1].strip() == tc['expected'].strip() for tc in ex['tests']):
                errs.append(f'{lab}: an empty program passes all tests')
    return errs


def main(argv: list[str]) -> int:
    bad = 0
    for a in argv:
        errs = check_topic(Path(a))
        print(('FAIL ' if errs else 'ok   ') + a)
        for e in errs:
            print('   -', e)
        bad += bool(errs)
    print(f'{len(argv) - bad}/{len(argv)} topic files OK')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
