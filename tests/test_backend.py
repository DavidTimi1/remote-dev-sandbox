"""
Automated backend unit & integration test suite for RemoteAI IDE (stdlib unittest).
Covers security guards, SQLite WAL state store, harness token parsing,
and situational zero-noise Telegram presenter.
"""
import os
import hmac
import json
import time
import hashlib
import asyncio
import tempfile
import unittest
import urllib.parse
from pathlib import Path

from backend.security import (
    resolve_safe_path,
    verify_telegram_init_data,
    mask_secrets,
    check_shell_safety,
    create_ws_ticket,
    consume_ws_ticket,
)
from backend.store import StateStore, validate_workspace_path, APP_DIR
from harnesses.aider_harness import parse_aider_usage
from backend.presenter import (
    build_presentation_plan,
    format_telegram_response,
    format_usage_report,
)


def _make_init_data(bot_token: str, user_id: int, auth_date: int) -> str:
    params = {
        "auth_date": str(auth_date),
        "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
        "user": json.dumps({"id": user_id, "first_name": "Dev"}),
    }
    check_str = "\n".join(f"{k}={v}" for k, v in sorted(params.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    sig = hmac.new(secret_key, check_str.encode(), hashlib.sha256).hexdigest()
    params["hash"] = sig
    return urllib.parse.urlencode(params)


class TestRemoteAIBackend(unittest.TestCase):
    def test_resolve_safe_path_blocks_traversal_and_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = tmp_path / "repo"
            repo.mkdir()
            inside = repo / "app.py"
            inside.write_text("print('ok')")

            outside = tmp_path / "secret.txt"
            outside.write_text("top-secret")

            resolved = resolve_safe_path("app.py", str(repo))
            self.assertEqual(resolved, str(inside.resolve()))

            with self.assertRaises(PermissionError):
                resolve_safe_path("../secret.txt", str(repo))

            link = repo / "evil_link.txt"
            link.symlink_to(outside)
            with self.assertRaises(PermissionError):
                resolve_safe_path("evil_link.txt", str(repo))

    def test_verify_telegram_init_data_signature_and_expiry(self):
        token = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi"
        now = int(time.time())

        valid_data = _make_init_data(token, user_id=42, auth_date=now)
        res = verify_telegram_init_data(valid_data, bot_token=token, allowed_user_id=42)
        self.assertTrue(res["valid"])
        self.assertEqual(res["user"]["id"], 42)

        res_wrong = verify_telegram_init_data(valid_data, bot_token=token, allowed_user_id=99)
        self.assertFalse(res_wrong["valid"])

        expired = _make_init_data(token, user_id=42, auth_date=now - 100000)
        res_exp = verify_telegram_init_data(
            expired, bot_token=token, allowed_user_id=42, max_age_seconds=3600
        )
        self.assertFalse(res_exp["valid"])
        self.assertIn("expired", res_exp["error"].lower())

        res_bad = verify_telegram_init_data(valid_data + "tamper", bot_token=token, allowed_user_id=42)
        self.assertFalse(res_bad["valid"])

    def test_mask_secrets_and_shell_safety(self):
        sample = "Authorization: Bearer supersecrettoken123 and AIzaSyD-123456789012345678901234567890123"
        masked = mask_secrets(sample)
        self.assertNotIn("supersecrettoken123", masked)
        self.assertNotIn("AIzaSyD", masked)

        self.assertIsNotNone(check_shell_safety("rm -rf /"))
        self.assertIsNone(check_shell_safety("git status"))

    def test_ws_ticket_single_use_and_workspace_self_edit_guard(self):
        ticket = create_ws_ticket({"type": "bearer"})
        # First consumption succeeds
        ctx = consume_ws_ticket(ticket)
        self.assertIsNotNone(ctx)
        self.assertEqual(ctx["type"], "bearer")
        # Replay consumption fails immediately
        self.assertIsNone(consume_ws_ticket(ticket))
        self.assertIsNone(consume_ws_ticket("nonexistent"))

        # Self-edit guard blocks mounting the running IDE's own APP_DIR
        with self.assertRaises(ValueError):
            validate_workspace_path(APP_DIR)

    def test_state_store_sessions_and_usage_ledger(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "state.db")
            repo_a = os.path.join(tmp, "repo_a")
            os.makedirs(repo_a)

            s = StateStore(db_path=db_path)
            created = s.create_session("backend", repo_a, model="vertex_ai/gemini-2.5-pro", harness="aider")
            self.assertEqual(created["name"], "backend")
            self.assertEqual(s.get_active_session_name(), "backend")

            s.update_session_harness("backend", "claude-code")
            self.assertEqual(s.get_session("backend")["harness"], "claude-code")

            run_id = s.record_prompt_run(
                session_name="backend",
                surface="telegram",
                harness="aider",
                model="vertex_ai/gemini-2.5-flash",
                prompt="Fix login bug",
                status="success",
                intent_type="bugfix_brief",
                duration_ms=2300,
                input_tokens=1500,
                output_tokens=400,
                cost_usd=0.0012,
                files_changed=[{"file": "auth.py", "added": 5, "deleted": 2}],
                total_added=5,
                total_deleted=2,
                commit_sha="abc1234",
            )
            self.assertGreater(run_id, 0)

            usage = s.get_usage_summary(limit=5)
            self.assertEqual(usage["runs_24h"], 1)
            self.assertEqual(usage["total_input_tokens"], 1500)
            self.assertEqual(usage["recent_runs"][0]["commit_sha"], "abc1234")

    def test_parse_aider_usage_real_only(self):
        sample = "Tokens: 4.2k sent, 850 received. Cost: $0.0021 message, $0.0042 session."
        inp, out, cost = parse_aider_usage(sample)
        self.assertEqual(inp, 4200)
        self.assertEqual(out, 850)
        self.assertAlmostEqual(cost, 0.0021, places=4)
        self.assertEqual(parse_aider_usage("No usage line here"), (None, None, None))

    def test_presenter_situational_modes_and_no_token_spam(self):
        os.environ["ENABLE_GEMINI_PRESENTER"] = "false"
        with tempfile.TemporaryDirectory() as tmp:
            plan_q = asyncio.run(
                build_presentation_plan(
                    prompt="How does SQLite WAL work?",
                    raw_output="SQLite WAL appends writes to a write-ahead log.",
                    diff_info={"files": [], "total_added": 0, "total_deleted": 0, "patch": ""},
                    repo_path=tmp,
                )
            )
            self.assertEqual(plan_q.mode, "direct_answer")
            self.assertFalse(plan_q.show_git_actions)
            msg_q = format_telegram_response(plan_q, {"files": []}, {})
            self.assertNotIn("Tokenomics", msg_q)
            self.assertIn("SQLite WAL", msg_q)

            diff = {
                "files": [{"file": "backend/auth.py", "added": 4, "deleted": 1}],
                "total_added": 4,
                "total_deleted": 1,
                "patch": "@@ -1,2 +1,5 @@\n-old\n+new\n",
            }
            plan_fix = asyncio.run(
                build_presentation_plan(
                    prompt="Fix auth token bug",
                    raw_output="Fixed constant-time comparison.",
                    diff_info=diff,
                    repo_path=tmp,
                )
            )
            self.assertEqual(plan_fix.mode, "bugfix_brief")
            msg_fix = format_telegram_response(plan_fix, diff, {"sha": "a1b2c3d"})
            self.assertNotIn("Tokenomics", msg_fix)
            self.assertIn("backend/auth.py", msg_fix)
            self.assertIn("(+4, -1)", msg_fix)

            usage_text = format_usage_report(
                {
                    "runs_24h": 2,
                    "total_duration_ms": 4500,
                    "total_input_tokens": None,
                    "total_output_tokens": None,
                    "total_cost_usd": None,
                    "recent_runs": [
                        {
                            "prompt": "Fix auth bug",
                            "model": "vertex_ai/gemini-2.5-flash",
                            "duration_ms": 2100,
                            "total_added": 4,
                            "total_deleted": 1,
                            "created_at": time.time(),
                        }
                    ],
                },
                mode="full",
            )
            self.assertIn("Per-Prompt Breakdown", usage_text)
            self.assertIn("Fix auth bug", usage_text)


if __name__ == "__main__":
    unittest.main()
