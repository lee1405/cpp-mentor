"""Learning activities that keep a student engaged: warm-ups with spaced
review, predict-the-output, bug hunts, layered hints, compile-error
explanations and project quests.

Wherever possible the truth comes from really compiling and running code
(predict-the-output), not from trusting the AI.
"""
from __future__ import annotations

import json
import os
import random
import tempfile
from pathlib import Path
from typing import Any

from . import gamify as gm
from . import state as st
from .exercises_gen import generate_quiz
from .gemini_client import GeminiError, chat, chat_json
from .verify import _run


def _show(msgs: list[str]) -> None:
    for m in msgs:
        print(f"  * {m}")


def _interests(cfg: dict[str, Any]) -> str:
    return ", ".join(cfg.get("learner", {}).get("interests", [])) or "games, cricket, movies, apps"


def compile_and_run(cfg: dict[str, Any], source: str, lang: str) -> tuple[bool, str]:
    """Return (ok, stdout+stderr) from really building and running source."""
    comp = cfg.get("compiler", {})
    compiler = comp.get("cpp" if lang == "cpp" else "c", "g++" if lang == "cpp" else "gcc")
    flags = comp.get("cppflags" if lang == "cpp" else "cflags", "").split()
    exe = "prog.exe" if os.name == "nt" else "prog"
    with tempfile.TemporaryDirectory(prefix="cppmentor_") as tmp:
        d = Path(tmp)
        src = d / ("prog.cpp" if lang == "cpp" else "prog.c")
        src.write_text(source, encoding="utf-8")
        rc, out = _run([compiler, *flags, str(src), "-o", exe], d,
                       int(comp.get("compile_timeout_seconds", 60)))
        if rc != 0:
            return False, out
        rc, out = _run([str(d / exe)], d, int(comp.get("run_timeout_seconds", 10)))
        return rc == 0, out


def _ask(prompt: str) -> str | None:
    try:
        return input(prompt).strip()
    except (EOFError, KeyboardInterrupt):
        print()
        return None


def _lang(state: dict[str, Any], curriculum: dict[str, Any]) -> str:
    day = st.get_day(curriculum, state.get("current_day", 1)) or {}
    return "c" if day.get("phase", "").startswith("C Fundamentals") else "cpp"


# --------------------------------------------------------------------------
# Warm-up: easy wins first + spaced review of old topics
# --------------------------------------------------------------------------

def _all_topics(curriculum: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {t["id"]: t for d in curriculum.get("days", []) for t in d.get("topics", [])}


def _warmup_topics(state: dict[str, Any], curriculum: dict[str, Any], n: int) -> list[dict[str, Any]]:
    topics = _all_topics(curriculum)
    picked = [topics[t] for t in gm.due_reviews(state) if t in topics][:n]
    if len(picked) < n:
        done = [t for t in topics.values()
                if st.topic_status(state, t["id"]) == "completed" and t not in picked]
        random.shuffle(done)
        picked += done[: n - len(picked)]
    if not picked:
        cur = st.get_day(curriculum, state.get("current_day", 1)) or {}
        picked = cur.get("topics", [])[:1]
    return picked[:n]


def do_warmup(cfg: dict[str, Any], state: dict[str, Any], curriculum: dict[str, Any],
              questions: int = 3, silent_quest: bool = False) -> int:
    topics = _warmup_topics(state, curriculum, questions)
    if not topics:
        print("Nothing to warm up on yet.")
        return 0
    print("\nWARM-UP: quick recall questions - easy wins to get going.\n")
    correct = asked = 0
    for t in topics:
        try:
            qs = generate_quiz(cfg, t, count=1)
        except (GeminiError, ValueError) as e:
            print("Could not generate warm-up question:", e)
            continue
        if not qs:
            continue
        q = qs[0]
        asked += 1
        print(f"Q{asked} [{t['title']}]\n{q['question']}")
        for j, opt in enumerate(q.get("options", []), 1):
            print(f"   {j}) {opt}")
        raw = _ask("Your answer (number): ")
        if raw is None:
            break
        ok = raw.isdigit() and int(raw) - 1 == q.get("answer")
        gm.schedule_review(state, t["id"], ok)
        if ok:
            correct += 1
            print("Correct!\n")
        else:
            print(f"Not quite - answer was {q.get('answer', 0) + 1}. {q.get('explanation', '')}\n")
    if asked:
        msgs = gm.add_xp(state, "warmup_correct", gm.XP["warmup_correct"] * correct,
                         note=f"{correct}/{asked} warm-up")
        msgs += gm.add_xp(state, "warmup_done", note="warm-up finished")
        msgs += gm.complete_quest(state, "warmup")
        msgs += gm.touch_streak(state)
        _show(msgs)
        st.save_state(state)
    return correct


# --------------------------------------------------------------------------
# Predict the output (truth = actually running the program)
# --------------------------------------------------------------------------

_PREDICT_SYS = (
    "You write short C/C++ snippets for a beginner to mentally execute. Return ONLY JSON: "
    '{"code": "complete compilable program, 8-20 lines, deterministic, prints a few lines", '
    '"insight": "1-2 sentences: the concept this snippet reveals"}. '
    "Make it slightly tricky (e.g. integer division, off-by-one, operator precedence, "
    "pass-by-value) but fair for the topic. No input needed. No undefined behavior."
)


def do_predict(cfg: dict[str, Any], state: dict[str, Any], curriculum: dict[str, Any],
               topic: dict[str, Any]) -> bool | None:
    lang = _lang(state, curriculum)
    try:
        data = chat_json(cfg, _PREDICT_SYS,
                         f"Topic: {topic['title']}\nObjectives: {json.dumps(topic.get('objectives', []))}\n"
                         f"Language: {lang}")
        code = data["code"]
    except (GeminiError, KeyError, TypeError) as e:
        print("Could not generate a puzzle:", e)
        return None
    ok, truth = compile_and_run(cfg, code, lang)
    if not ok:
        print("That puzzle didn't compile - try again.")
        return None
    print("\nPREDICT THE OUTPUT - read the code, then type exactly what it prints.")
    print("(finish with an empty line)\n")
    print(code + "\n")
    lines: list[str] = []
    while True:
        line = _ask("> ")
        if line is None or line == "":
            break
        lines.append(line)
    guess = "\n".join(l.rstrip() for l in lines).strip()
    right = guess == truth.strip()
    print("\nActual output (from really running it):\n" + truth.strip())
    msgs: list[str] = []
    if right:
        print("\nYou read the code like a compiler!")
        msgs += gm.add_xp(state, "predict_correct", note="predicted correctly")
        g = gm.game(state)
        g["counters"]["predictions"] += 1
        if g["counters"]["predictions"] >= 10 and (m := gm.award_badge(state, "oracle")):
            msgs.append(m)
    else:
        print("\nDifferent - and that's where learning happens.")
        print("Insight:", data.get("insight", ""))
    gm.schedule_review(state, topic["id"], right)
    msgs += gm.complete_quest(state, "quiz")
    msgs += gm.touch_streak(state)
    _show(msgs)
    st.save_state(state)
    return right


# --------------------------------------------------------------------------
# Bug hunt
# --------------------------------------------------------------------------

_BUG_SYS = (
    "You create a 'find the bug' puzzle for a beginner. Return ONLY JSON: "
    '{"code": "a 10-25 line C/C++ program that COMPILES but has ONE realistic bug '
    'related to the topic", "bug": "precise description of the bug and the line", '
    '"fix": "how to fix it, 1-2 sentences"}.'
)

_JUDGE_SYS = (
    "You judge a beginner's bug diagnosis. Return ONLY JSON: "
    '{"correct": true/false, "feedback": "2-3 encouraging sentences; if wrong, give a '
    'nudge toward the bug WITHOUT revealing it"}. Accept answers that identify the '
    "right problem even if worded differently."
)


def do_bug(cfg: dict[str, Any], state: dict[str, Any], curriculum: dict[str, Any],
           topic: dict[str, Any]) -> None:
    lang = _lang(state, curriculum)
    try:
        data = chat_json(cfg, _BUG_SYS, f"Topic: {topic['title']}\nLanguage: {lang}")
        code, bug, fix = data["code"], data["bug"], data.get("fix", "")
    except (GeminiError, KeyError, TypeError) as e:
        print("Could not generate a bug hunt:", e)
        return
    print("\nBUG HUNT - this program has exactly ONE bug. Find it!\n")
    print(code + "\n")
    msgs: list[str] = []
    for attempt in range(1, 3):
        guess = _ask("What's the bug? (or 'give up'): ")
        if not guess or guess.lower() == "give up":
            break
        try:
            verdict = chat_json(cfg, _JUDGE_SYS,
                                f"Code:\n{code}\nReal bug: {bug}\nStudent says: {guess}")
        except GeminiError as e:
            print("Judge error:", e)
            return
        print(verdict.get("feedback", ""))
        if verdict.get("correct"):
            msgs += gm.add_xp(state, "bug_found", note="bug found")
            g = gm.game(state)
            g["counters"]["bugs"] += 1
            if g["counters"]["bugs"] >= 5 and (m := gm.award_badge(state, "bug_hunter")):
                msgs.append(m)
            gm.schedule_review(state, topic["id"], True)
            break
    else:
        guess = None
    if not msgs:
        print(f"\nThe bug: {bug}\nFix: {fix}")
        gm.schedule_review(state, topic["id"], False)
    msgs += gm.complete_quest(state, "quiz")
    msgs += gm.touch_streak(state)
    _show(msgs)
    st.save_state(state)


# --------------------------------------------------------------------------
# Hints & compile-error coaching (never gives the full answer)
# --------------------------------------------------------------------------

_HINT_LEVELS = {
    1: "Give a conceptual nudge as a guiding QUESTION. Do not mention syntax or code.",
    2: "Point to the specific idea or part of their code to look at, and name the technique.",
    3: "Give step-by-step pseudocode (no real C/C++ code). Still do not write the solution.",
}


def do_hint(cfg: dict[str, Any], state: dict[str, Any], exercise: dict[str, Any] | None) -> None:
    if not exercise:
        print("No active exercise. Run /exercise first.")
        return
    hints = state.setdefault("hints", {})
    level = min(hints.get(exercise["id"], 0) + 1, 3)
    hints[exercise["id"]] = level
    sol = st.work_path(exercise["id"], "solution." + ("cpp" if exercise.get("language") == "cpp" else "c"))
    mine = sol.read_text(encoding="utf-8") if sol.exists() else "(nothing written yet)"
    system = ("You are a kind C/C++ mentor giving a hint on an exercise. NEVER reveal the full "
              f"solution or complete code. Hint level {level}/3: {_HINT_LEVELS[level]} "
              "Max 80 words. End with a small encouragement.")
    try:
        reply = chat(cfg, system, [], f"Exercise:\n{exercise['prompt']}\n\nStudent's code so far:\n{mine}")
    except GeminiError as e:
        print("ERROR:", e)
        return
    print(f"\nHINT {level}/3: {reply}\n")
    st.save_state(state)


def do_explain_error(cfg: dict[str, Any], state: dict[str, Any], exercise: dict[str, Any] | None) -> None:
    if not exercise:
        print("No active exercise. Run /exercise first.")
        return
    attempts = state["exercises"].get(exercise["id"], {}).get("attempts", [])
    last = attempts[-1] if attempts else None
    if not last:
        print("Submit your solution first (/submit), then I can explain what went wrong.")
        return
    if not last.get("compiled", True):
        problem = "Compiler output:\n" + last.get("compile_output", "")
    else:
        fails = [t for t in last.get("tests", []) if not t["passed"]]
        problem = "Failing tests:\n" + "\n".join(f"{t['name']}: {t['detail']}" for t in fails)
    sol = st.work_path(exercise["id"], "solution." + ("cpp" if exercise.get("language") == "cpp" else "c"))
    mine = sol.read_text(encoding="utf-8") if sol.exists() else ""
    system = ("You are a patient C/C++ mentor. Explain in plain beginner language what this error "
              "or failure means and where to look. Do NOT write the corrected code. "
              "Under 120 words, friendly tone. Remind them errors are normal and a great teacher.")
    try:
        print("\n" + chat(cfg, system, [], f"{problem}\n\nTheir code:\n{mine}") + "\n")
    except GeminiError as e:
        print("ERROR:", e)


# --------------------------------------------------------------------------
# Project quests (build something real)
# --------------------------------------------------------------------------

def do_project(cfg: dict[str, Any], state: dict[str, Any], curriculum: dict[str, Any]) -> None:
    proj = state.get("project")
    if proj and not proj.get("done"):
        print(f"\nACTIVE PROJECT: {proj['title']}\n{proj['brief']}\n")
        ans = _ask("Finished it and it runs? (yes / no): ")
        if ans and ans.lower().startswith("y"):
            proj["done"] = True
            msgs = gm.add_xp(state, "project_done", note=proj["title"])
            if m := gm.award_badge(state, "project"):
                msgs.append(m)
            _show(msgs)
            st.save_state(state)
        return
    day = st.get_day(curriculum, state.get("current_day", 1)) or {}
    done_titles = [t["title"] for t in _all_topics(curriculum).values()
                   if st.topic_status(state, t["id"]) == "completed"][-12:]
    system = ("You design a small, FUN, real-world coding project for a college fresher using only "
              "the concepts they know. Return ONLY JSON: {\"title\": \"...\", \"brief\": \"What to "
              "build, 4-6 numbered milestones, and a stretch goal. Under 160 words.\"}.")
    try:
        data = chat_json(cfg, system,
                         f"Student interests: {_interests(cfg)}\nLanguage: "
                         f"{_lang(state, curriculum)}\nTopics learned: {done_titles}\n"
                         f"Current phase: {day.get('phase')}")
    except GeminiError as e:
        print("Could not create a project:", e)
        return
    state["project"] = {"title": data["title"], "brief": data["brief"], "done": False}
    st.save_state(state)
    print(f"\nNEW PROJECT QUEST: {data['title']}\n{data['brief']}\n")
    print("Build it in your editor, then run /project again to claim your reward.")


# --------------------------------------------------------------------------
# Minimum mode: 10 minutes on a bad day keeps the habit alive
# --------------------------------------------------------------------------

def do_min(cfg: dict[str, Any], state: dict[str, Any], curriculum: dict[str, Any],
           topic: dict[str, Any]) -> None:
    print("\n10-MINUTE MODE: a warm-up question and one puzzle. Small step, streak kept.")
    do_warmup(cfg, state, curriculum, questions=1)
    do_predict(cfg, state, curriculum, topic)
