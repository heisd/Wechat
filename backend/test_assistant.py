import os
import unittest
from unittest.mock import patch

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.assistant import _recent
from app.main import app, identity


class AssistantTest(unittest.TestCase):
    def setUp(self):
        _recent.clear()
        self.addCleanup(_recent.clear)
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.body = {
            "question": "哪天消息最多？",
            "summary": {
                "start": "2026-10-01", "end": "2026-10-08", "messages": 24,
                "active_days": 5, "participants": 2, "photos": 1, "audio": 3,
                "files": 0, "peak_hour": 20,
                "busiest": [{"date": "2026-10-03", "messages": 12}],
            },
        }
        app.dependency_overrides[identity] = lambda: {"id": "fiction"}

    def send(self, **extras):
        return self.client.post("/api/assistant", json={**self.body, **extras})

    def test_requires_login(self):
        app.dependency_overrides.clear()
        self.assertIn(self.send().status_code, (401, 403))
        url = "/api/assistant/history"
        self.assertIn(self.client.get(url).status_code, (401, 403))
        self.assertIn(self.client.delete(url + "/00000000-0000-0000-0000-000000000001").status_code, (401, 403))

    @patch.dict(os.environ, DEEPSEEK_API_KEY="")
    def test_disabled_and_bounded(self):
        self.assertEqual(self.send().status_code, 503)
        for invalid in [{"question": "  "}, {"excerpts": ["x"] * 9},
                        {"messages": ["private"]}, {"summary": {**self.body["summary"], "name": "A"}}]:
            self.assertEqual(self.send(**invalid).status_code, 422)

    @patch.dict(os.environ, DEEPSEEK_API_KEY="test-only")
    @patch("httpx.AsyncClient.post")
    def test_response_and_rate_limit(self, post):
        post.return_value = httpx.Response(
            200, request=httpx.Request("POST", "https://example.test"),
            json={"choices": [{"message": {"content": "10 月 3 日，共 12 条。"}}]},
        )
        with patch("app.main.database", return_value=[{"id": "saved"}]) as database:
            response = self.send(excerpts=["摘录"])
        self.assertEqual(response.json(), {"answer": "10 月 3 日，共 12 条。", "history_id": "saved"})
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        record = database.call_args.kwargs["json"]
        self.assertEqual(record["user_id"], "fiction")
        self.assertEqual(record["start_date"], "2026-10-01")
        self.assertEqual(set(record), {"user_id", "start_date", "end_date", "question", "answer"})
        self.assertEqual(self.send().status_code, 429)
        post.assert_awaited_once()
        self.assertEqual(post.call_args.args[0], "https://api.deepseek.com/chat/completions")
        self.assertIn('"excerpts": ["摘录"]', post.call_args.kwargs["json"]["messages"][1]["content"])

    @patch.dict(os.environ, DEEPSEEK_API_KEY="test-only")
    @patch("httpx.AsyncClient.post")
    def test_provider_error_is_sanitized(self, post):
        post.return_value = httpx.Response(401, text="sensitive detail")
        response = self.send(excerpts=["一起去公园"])
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("sensitive", response.text)
        self.assertIn("一起去公园", post.call_args.kwargs["json"]["messages"][1]["content"])

    @patch("app.main.answer", return_value={"answer": "临时回答"})
    @patch("app.main.database", side_effect=HTTPException(503, "offline"))
    def test_answer_survives_failed_save(self, database, answer):
        self.assertEqual(self.send().json(), {"answer": "临时回答", "history_id": None})

    @patch("app.main.database")
    def test_history_scoped_pagination_and_delete(self, database):
        database.return_value = [{"id": str(i)} for i in range(11)]
        url = "/api/assistant/history"
        response = self.client.get(url + "?offset=10&user_id=other")
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        self.assertTrue(response.json()["has_more"])
        self.assertEqual(len(response.json()["items"]), 10)
        resource = database.call_args.args[1]
        self.assertIn("user_id=eq.fiction", resource)
        self.assertIn("offset=10&limit=11", resource)
        self.assertNotIn("other", resource)
        self.assertEqual(self.client.get(url + "?offset=-1").status_code, 422)
        self.assertEqual(self.client.delete(url + "/oops").status_code, 422)
        record_id = "00000000-0000-0000-0000-000000000001"
        self.assertEqual(self.client.delete(url + "/" + record_id).status_code, 204)
        database.assert_called_with("DELETE", "assistant_history?user_id=eq.fiction&id=eq." + record_id,
                                    {"id": "fiction"})
