import os
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

import jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

from app.main import app

ORIGIN = "https://example.test"
DB = os.getenv("TEST_NEON_DATABASE_URL")


class NeonTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        env = patch.dict(os.environ, NEON_DATABASE_URL=DB or "unused",
                         NEON_AUTH_URL=ORIGIN + "/neondb/auth")
        env.start()
        self.addCleanup(env.stop)
        self.key = Ed25519PrivateKey.generate()
        keys = patch("app.neon.keys")
        keys.start().return_value.get_signing_key_from_jwt.return_value.key = self.key.public_key()
        self.addCleanup(keys.stop)

    def token(self, **overrides):
        claims = dict(sub=str(uuid4()), iss=ORIGIN, aud=ORIGIN, exp=int(time.time())+60)
        claims.update(overrides)
        return {"Authorization": "Bearer " + jwt.encode(claims, self.key, algorithm="EdDSA")}

    def test_reject_invalid_sessions(self):
        for change in [dict(iss="other"), dict(aud="other"), dict(exp=1), dict(sub="invalid")]:
            response = self.client.get("/api/conversations", headers=self.token(**change))
            self.assertEqual(response.status_code, 401)

    def test_partial_configuration_fails_closed(self):
        with patch.dict(os.environ, NEON_DATABASE_URL=""):
            self.assertFalse(self.client.get("/api/health").json()["configured"])
            self.assertEqual(self.client.get("/api/conversations", headers=self.token()).status_code, 503)

    @unittest.skipUnless(DB, "requires a dedicated test DB with neon/schema.sql")
    def test_roundtrip_and_isolation(self):
        a, b = self.token(), self.token()
        path = "/api/conversations"
        payload = {"name": "fixture", "messages": [
            {"sender": "小满", "timestamp": "2026-06-01T04:00:00Z", "content": "早安"}]}
        result = self.client.post(path, json=payload, headers=a)
        self.assertEqual(result.status_code, 201, result.text)
        item = path + "/" + result.json()["id"]
        try:
            self.assertEqual(len(self.client.get(path, headers=a).json()), 1)
            self.assertEqual(self.client.get(path, headers=b).json(), [])
            self.assertEqual(self.client.get(item, headers=b).status_code, 404)
            self.assertEqual(self.client.delete(item, headers=b).status_code, 204)
            self.assertEqual(self.client.get(item, headers=a).json()["messages"][0]["content"], "早安")
        finally:
            self.client.delete(item, headers=a)
        self.assertEqual(self.client.get(item, headers=a).status_code, 404)
