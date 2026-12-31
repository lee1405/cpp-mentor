"""Motivation engine: XP, levels, daily streak (with freezes), badges,
daily quests and spaced-repetition scheduling.

Rewards are only given for *verified learning* (passed tests, correct
answers), never for time spent, so they can't be farmed.
All data lives in state["game"] and state["reviews"].
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

XP = {
    "session": 5,
    "warmup_correct": 5,
    "warmup_done": 10,
    "exercise_first_try": 75,
    "exercise_pass": 50,
    "exercise_with_solution": 10,
    "quiz_correct": 10,
    "quiz_perfect": 20,
    "predict_correct": 15,
    "bug_found": 25,
    "review_correct": 8,
    "project_done": 150,
    "topic_done": 20,
    "quests_all": 40,
}

# (min_xp, title)
LEVELS = [
    (0, "Hello World Rookie"),
    (100, "Semicolon Hunter"),
    (300, "Pointer Apprentice"),
    (650, "Segfault Survivor"),
    (1100, "Memory Manager"),
    (1700, "Template Wrangler"),
    (2500, "STL Ninja"),
    (3500, "Algorithm Architect"),
    (5000, "Systems Hacker"),
    (7000, "C++ Master"),
]

BADGES = {
    "first_pass": ("First Blood", "Passed your first exercise"),
    "first_try": ("Clean Shot", "Passed an exercise on the first try"),
    "streak_3": ("On a Roll", "3-day streak"),
    "streak_7": ("Week Warrior", "7-day streak"),
    "streak_30": ("Unstoppable", "30-day streak"),
    "bug_hunter": ("Bug Hunter", "Found 5 bugs"),
    "oracle": ("Compiler Oracle", "Predicted 10 outputs correctly"),
    "perfect_quiz": ("Perfectionist", "Scored 100% on a quiz"),
    "comeback": ("Comeback Kid", "Returned after 3+ days away"),
    "project": ("Maker", "Finished a project quest"),
    "phase_1": ("C Graduate", "Finished the C Fundamentals phase"),
    "phase_2": ("C++ Graduate", "Finished the C++ Core phase"),
    "xp_1000": ("Four Digits", "Reached 1000 XP"),
}

# Leitner boxes: days until the next review after each successful recall.
REVIEW_INTERVALS = [1, 3, 7, 14, 30]

DAILY_QUESTS = [
    ("warmup", "Do the warm-up (/warmup)"),
    ("exercise", "Pass one coding exercise (/exercise)"),
    ("quiz", "Finish a quiz or puzzle (/quiz, /predict or /bug)"),
]


def today() -> str:
    return date.today().isoformat()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def default_game() -> dict[str, Any]:
    return {
        "xp": 0,
        "streak": 0,
        "best_streak": 0,
        "last_active": None,
        "freezes": 1,
        "badges": {},
        "counters": {"bugs": 0, "predictions": 0},
        "active_days": [],
        "quests": {"date": None, "done": []},
        "log": [],
    }


def game(state: dict[str, Any]) -> dict[str, Any]:
    g = state.setdefault("game", default_game())
    for k, v in default_game().items():
        g.setdefault(k, v)
    state.setdefault("reviews", {})
    return g


def level_info(xp: int) -> dict[str, Any]:
    idx = 0
    for i, (need, _) in enumerate(LEVELS):
        if xp >= need:
            idx = i
    cur = LEVELS[idx][0]
    nxt = LEVELS[idx + 1][0] if idx + 1 < len(LEVELS) else None
    return {
        "level": idx + 1,
        "title": LEVELS[idx][1],
        "xp": xp,
        "next_at": nxt,
        "progress": 1.0 if nxt is None else (xp - cur) / (nxt - cur),
    }


def award_badge(state: dict[str, Any], key: str) -> str | None:
    g = game(state)
    if key in g["badges"] or key not in BADGES:
        return None
    g["badges"][key] = _now()
    name, desc = BADGES[key]
    return f"BADGE UNLOCKED: {name} - {desc}"


def add_xp(state: dict[str, Any], kind: str, amount: int | None = None,
           note: str = "") -> list[str]:
    """Add XP and return human-readable messages (xp, level-up, badges)."""
    g = game(state)
    amt = XP[kind] if amount is None else amount
    if amt <= 0:
        return []
    before = level_info(g["xp"])["level"]
    g["xp"] += amt
    g["log"].append({"at": _now(), "kind": kind, "xp": amt, "note": note})
    g["log"] = g["log"][-200:]
    msgs = [f"+{amt} XP" + (f" ({note})" if note else "")]
    after = level_info(g["xp"])
    if after["level"] > before:
        msgs.append(f"LEVEL UP! You are now level {after['level']}: {after['title']}")
    if g["xp"] >= 1000:
        b = award_badge(state, "xp_1000")
        if b:
            msgs.append(b)
    return msgs


def touch_streak(state: dict[str, Any]) -> list[str]:
    """Call once per active day. Handles streak, freezes and comebacks."""
    g = game(state)
    t = today()
    if g["last_active"] == t:
        return []
    msgs: list[str] = []
    last = g["last_active"]
    if last is None:
        g["streak"] = 1
    else:
        gap = (date.fromisoformat(t) - date.fromisoformat(last)).days
        if gap == 1:
            g["streak"] += 1
        else:
            missed = gap - 1
            if missed <= g["freezes"] and g["streak"] > 0:
                g["freezes"] -= missed
                g["streak"] += 1
                msgs.append(f"Streak freeze used on {missed} missed day(s). Streak saved!")
            else:
                if g["streak"] >= 3:
                    msgs.append(f"Your {g['streak']}-day streak ended. Start a new one today!")
                g["streak"] = 1
            if gap >= 4:
                b = award_badge(state, "comeback")
                if b:
                    msgs.append(b)
    g["last_active"] = t
    if t not in g["active_days"]:
        g["active_days"].append(t)
    g["best_streak"] = max(g["best_streak"], g["streak"])
    if g["streak"] % 7 == 0 and g["freezes"] < 2:
        g["freezes"] += 1
        msgs.append("You earned a streak freeze!")
    for n in (3, 7, 30):
        if g["streak"] >= n:
            b = award_badge(state, f"streak_{n}")
            if b:
                msgs.append(b)
    msgs.append(f"Streak: {g['streak']} day(s)")
    return msgs


def complete_quest(state: dict[str, Any], quest: str) -> list[str]:
    g = game(state)
    q = g["quests"]
    if q.get("date") != today():
        q["date"], q["done"] = today(), []
    if quest in q["done"]:
        return []
    q["done"].append(quest)
    msgs = [f"Quest complete: {dict(DAILY_QUESTS)[quest]}"]
    if len(q["done"]) == len(DAILY_QUESTS):
        msgs.append("ALL DAILY QUESTS DONE!")
        msgs += add_xp(state, "quests_all", note="daily quests")
    return msgs


def quest_board(state: dict[str, Any]) -> str:
    g = game(state)
    done = g["quests"]["done"] if g["quests"].get("date") == today() else []
    return "\n".join(f"  [{'x' if k in done else ' '}] {label}" for k, label in DAILY_QUESTS)


def on_exercise_result(state: dict[str, Any], status: str, attempt_no: int) -> list[str]:
    msgs: list[str] = []
    if status == "passed":
        first = attempt_no == 1
        msgs += add_xp(state, "exercise_first_try" if first else "exercise_pass",
                       note="first try!" if first else "exercise passed")
        for b in ("first_pass", "first_try" if first else None):
            if b and (m := award_badge(state, b)):
                msgs.append(m)
        msgs += complete_quest(state, "exercise")
    elif status == "passed_with_solution":
        msgs += add_xp(state, "exercise_with_solution", note="study the solution")
    msgs += touch_streak(state)
    return msgs


def on_quiz_result(state: dict[str, Any], score: int, total: int) -> list[str]:
    msgs = add_xp(state, "quiz_correct", XP["quiz_correct"] * score, note=f"{score}/{total}")
    if total and score == total:
        msgs += add_xp(state, "quiz_perfect", note="perfect score")
        if m := award_badge(state, "perfect_quiz"):
            msgs.append(m)
    msgs += complete_quest(state, "quiz")
    msgs += touch_streak(state)
    return msgs


# ---- Spaced repetition (Leitner) ------------------------------------------

def schedule_review(state: dict[str, Any], topic_id: str, correct: bool) -> None:
    game(state)
    r = state["reviews"].setdefault(topic_id, {"box": 0, "due": today(), "misses": 0})
    if correct:
        r["box"] = min(r["box"] + 1, len(REVIEW_INTERVALS) - 1)
    else:
        r["box"] = 0
        r["misses"] += 1
    r["due"] = (date.today() + timedelta(days=REVIEW_INTERVALS[r["box"]])).isoformat()


def due_reviews(state: dict[str, Any]) -> list[str]:
    """Topic ids due for review, most-missed first."""
    game(state)
    due = [(r.get("misses", 0), tid) for tid, r in state["reviews"].items()
           if r.get("due", today()) <= today()]
    return [tid for _, tid in sorted(due, reverse=True)]


def weak_topics(state: dict[str, Any], limit: int = 3) -> list[str]:
    game(state)
    ranked = sorted(state["reviews"].items(), key=lambda kv: -kv[1].get("misses", 0))
    return [tid for tid, r in ranked if r.get("misses", 0) > 0][:limit]


# ---- Display ---------------------------------------------------------------

def bar(frac: float, width: int = 20) -> str:
    filled = int(max(0.0, min(1.0, frac)) * width)
    return "[" + "#" * filled + "-" * (width - filled) + "]"


def profile_card(state: dict[str, Any], name: str = "Learner") -> str:
    g = game(state)
    li = level_info(g["xp"])
    nxt = f"/{li['next_at']}" if li["next_at"] else " (max)"
    badges = ", ".join(BADGES[k][0] for k in g["badges"]) or "none yet"
    return (
        f"{name} - Level {li['level']}: {li['title']}\n"
        f"XP {g['xp']}{nxt} {bar(li['progress'])}\n"
        f"Streak: {g['streak']} day(s) (best {g['best_streak']}), freezes: {g['freezes']}\n"
        f"Badges: {badges}\n"
        f"Today's quests:\n{quest_board(state)}"
    )


def days_since_active(state: dict[str, Any]) -> int | None:
    last = game(state)["last_active"]
    if not last:
        return None
    return (date.today() - date.fromisoformat(last)).days
