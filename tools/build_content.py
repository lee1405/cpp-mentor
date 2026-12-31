"""Merge content_src/topics/*.json into the files the website loads.

Writes web/content/{lessons,exercises,curriculum}.json. Run after verify_content.py.
Existing exercises from the repo-root exercises.json are kept; topic exercises are added
and linked into each topic's exercise_ids.
"""
import json
import re
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from verify_content import FORBIDDEN, build  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'web' / 'content'


def guess_lang(code: str, topic_id: str) -> str:
    # mirrors guessLang in web/js/learn.js
    if re.search(r'<stdio\.h>', code) and not re.search(r'<iostream>|std::', code):
        return 'c'
    return 'c' if topic_id.startswith('c-') and not re.search(r'<iostream>|std::|class ', code) else 'cpp'


def mark_runnable(lessons: dict) -> int:
    """Lesson snippets that do not build standalone (fragments) become display-only."""
    demoted = 0
    with tempfile.TemporaryDirectory() as d:
        for tid, t in lessons.items():
            for i, sec in enumerate(t['lesson']):
                code = sec.get('code')
                if not code or sec.get('display_only'):
                    continue
                ok = not FORBIDDEN.search(code) and build(code, guess_lang(code, tid), Path(d), 'x')[0]
                if not ok:
                    sec['display_only'] = True
                    demoted += 1
    return demoted


def insert_projects(curriculum: dict, projects: list[dict], lessons: dict) -> None:
    """Add each project as its own day right after the topic it follows, then renumber."""
    days = curriculum['days']
    for p in projects:
        if p['id'] not in lessons:
            continue  # not written yet
        i = next(k for k, d in enumerate(days) if any(t['id'] == p['after'] for t in d['topics']))
        topic = {'id': p['id'], 'title': p['title'], 'objectives': p['objectives'], 'exercise_ids': [],
                 'quiz_count': len(lessons[p['id']]['quiz']), 'project': True}
        days.insert(i + 1, {'day': 0, 'phase': days[i]['phase'], 'topics': [topic]})
    for n, d in enumerate(days, 1):
        d['day'] = n
    for ph in curriculum['phases']:
        nums = [d['day'] for d in days if d['phase'] == ph['name'] or d['phase'] == ph['name'].replace(' and ', ' & ')]
        if nums:
            ph['days'] = f'{nums[0]}-{nums[-1]}'


def main() -> None:
    curriculum = json.loads((ROOT / 'curriculum.json').read_text())
    exercises = json.loads((ROOT / 'exercises.json').read_text())['exercises']
    ids = {e['id'] for e in exercises}
    projects = json.loads((ROOT / 'content_src' / 'projects.json').read_text())
    lessons: dict[str, dict] = {}

    for path in sorted((ROOT / 'content_src' / 'topics').glob('*.json')):
        t = json.loads(path.read_text())
        new = t.pop('exercises', [])
        for e in new:
            if e['id'] in ids:
                raise SystemExit(f'duplicate exercise id {e["id"]}')
            ids.add(e['id'])
            exercises.append(e)
        t['exercise_ids'] = [e['id'] for e in new]
        lessons[t.pop('id')] = t

    insert_projects(curriculum, projects, lessons)
    print(f'{mark_runnable(lessons)} lesson snippets are display-only (fragments or non-browser code)')
    topic_ids = set()
    for d in curriculum['days']:
        for topic in d['topics']:
            topic_ids.add(topic['id'])
            extra = lessons.get(topic['id'], {}).get('exercise_ids', [])
            topic['exercise_ids'] = list(dict.fromkeys(topic.get('exercise_ids', []) + extra))
    unknown = set(lessons) - topic_ids - {p['id'] for p in projects}
    if unknown:
        raise SystemExit(f'topic files for unknown topics: {sorted(unknown)}')

    OUT.mkdir(parents=True, exist_ok=True)
    dump = lambda name, obj: (OUT / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))  # noqa: E731
    dump('lessons.json', lessons)
    dump('exercises.json', {'exercises': exercises})
    dump('curriculum.json', curriculum)
    covered = sum(1 for tid in topic_ids if tid in lessons)
    print(f'lessons for {covered}/{len(topic_ids)} topics, {len(exercises)} exercises')


if __name__ == '__main__':
    main()
