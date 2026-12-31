"""Offline tests (no Gemini key needed): python -m unittest discover tests"""
import unittest
from datetime import date, timedelta
from unittest import mock

from cpp_mentor import coach, gamify as gm


def _state(last_days_ago=None, streak=0, freezes=1):
    s = {}
    g = gm.game(s)
    g["streak"], g["freezes"] = streak, freezes
    if last_days_ago is not None:
        g["last_active"] = (date.today() - timedelta(days=last_days_ago)).isoformat()
    return s


class StreakTests(unittest.TestCase):
    def test_consecutive_day_extends(self):
        s = _state(1, streak=4)
        gm.touch_streak(s)
        self.assertEqual(s["game"]["streak"], 5)

    def test_same_day_is_idempotent(self):
        s = _state(0, streak=4)
        self.assertEqual(gm.touch_streak(s), [])
        self.assertEqual(s["game"]["streak"], 4)

    def test_freeze_saves_one_missed_day(self):
        s = _state(2, streak=5, freezes=1)
        gm.touch_streak(s)
        self.assertEqual((s["game"]["streak"], s["game"]["freezes"]), (6, 0))

    def test_long_gap_resets_and_grants_comeback(self):
        s = _state(6, streak=9, freezes=2)
        gm.touch_streak(s)
        self.assertEqual(s["game"]["streak"], 1)
        self.assertIn("comeback", s["game"]["badges"])


class XpTests(unittest.TestCase):
    def test_level_up_message(self):
        s = _state()
        msgs = gm.add_xp(s, "project_done")
        self.assertTrue(any("LEVEL UP" in m for m in msgs))
        self.assertEqual(gm.level_info(s["game"]["xp"])["level"], 2)

    def test_first_try_pays_more_than_retry(self):
        a, b = _state(), _state()
        gm.on_exercise_result(a, "passed", 1)
        gm.on_exercise_result(b, "passed", 2)
        self.assertGreater(a["game"]["xp"], b["game"]["xp"])

    def test_three_quests_give_bonus_once(self):
        s = _state()
        for q in ("warmup", "exercise", "quiz", "quiz"):
            gm.complete_quest(s, q)
        self.assertEqual(s["game"]["xp"], gm.XP["quests_all"])


class ReviewTests(unittest.TestCase):
    def test_miss_resets_box_and_is_due_tomorrow(self):
        s = _state()
        gm.schedule_review(s, "c-pointers", True)
        gm.schedule_review(s, "c-pointers", True)
        self.assertEqual(s["reviews"]["c-pointers"]["box"], 2)
        gm.schedule_review(s, "c-pointers", False)
        self.assertEqual(s["reviews"]["c-pointers"]["box"], 0)
        self.assertEqual(gm.weak_topics(s), ["c-pointers"])


class PredictTests(unittest.TestCase):
    CODE = '#include <stdio.h>\nint main(void){printf("%d\\n", 7/2);return 0;}\n'

    def test_truth_comes_from_running_the_code(self):
        ok, out = coach.compile_and_run({}, self.CODE, "c")
        self.assertTrue(ok)
        self.assertEqual(out.strip(), "3")

    def test_predict_awards_xp_on_correct_guess(self):
        s = _state()
        topic = {"id": "c-variables", "title": "Variables", "objectives": []}
        cur = {"days": [{"day": 1, "phase": "C Fundamentals", "topics": [topic]}]}
        s["current_day"] = 1
        with mock.patch.object(coach, "chat_json", return_value={"code": self.CODE, "insight": "int div"}), \
             mock.patch.object(coach, "_ask", side_effect=["3", ""]), \
             mock.patch.object(coach.st, "save_state"):
            self.assertTrue(coach.do_predict({}, s, cur, topic))
        self.assertEqual(s["game"]["counters"]["predictions"], 1)
        self.assertGreaterEqual(s["game"]["xp"], gm.XP["predict_correct"])


if __name__ == "__main__":
    unittest.main()
