import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app.main import app, identity

class APITest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
    def tearDown(self):
        app.dependency_overrides.clear()
    def test_health(self):
        self.assertEqual(self.client.get('/api/health').json()['status'], 'ok')
    def test_requires_auth(self):
        self.assertIn(self.client.get('/api/conversations').status_code, (401,403))
    def test_create_validates_and_uses_verified_owner(self):
        app.dependency_overrides[identity] = lambda: {'id': 'verified-user', 'headers': {}}
        async def database(method, resource, user, **kwargs):
            self.assertEqual(method, 'POST')
            self.assertEqual(kwargs['json']['user_id'], 'verified-user')
            self.assertEqual(kwargs['json']['message_count'], 1)
            return [{'id': 'example', **kwargs['json']}]
        with patch('app.main.database', database):
            response = self.client.post('/api/conversations', json={'name':'test', 'user_id':'attacker', 'messages':[{'sender':'me', 'timestamp':'2026-11-01T10:00:00+08:00', 'content':'hello'}]})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['user_id'], 'verified-user')
        self.assertEqual(self.client.post('/api/conversations', json={'name':'x','messages':[]}).status_code,422)
    def test_read_missing_and_uuid_validation(self):
        app.dependency_overrides[identity] = lambda: {'id':'verified-user','headers':{}}
        async def database(*args, **kwargs): return []
        with patch('app.main.database', database):
            self.assertEqual(self.client.get('/api/conversations/00000000-0000-0000-0000-000000000001').status_code,404)
            self.assertEqual(self.client.get('/api/conversations/not-a-uuid').status_code,422)
    def test_oversized_body(self):
        response = self.client.post('/api/conversations', content=b' '*(10*1024*1024+1), headers={'Content-Type':'application/json'})
        self.assertEqual(response.status_code,413)

if __name__ == '__main__': unittest.main()
