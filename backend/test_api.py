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

    def test_multimedia_roundtrip_keeps_metadata_without_binary_upload(self):
        app.dependency_overrides[identity] = lambda: {'id':'verified-user','headers':{}}
        messages = [
            {'sender':'我','timestamp':'2026-11-01T10:00:00+08:00','content':'hello'},
            {'sender':'我','timestamp':'2026-11-01T10:01:00+08:00','type':'image','attachment':{'path':'media/晚霞.jpg'},'extractedText':'公园'},
            {'sender':'我','timestamp':'2026-11-01T10:02:00+08:00','type':'video','attachment':{'path':'media/videos/clip.mp4','duration':6.5,'mimeType':'video/mp4'}},
            {'sender':'我','timestamp':'2026-11-01T10:03:00+08:00','type':'audio','attachment':{'name':'招呼.mp3','duration':12.5},'transcript':'公园见'},
            {'sender':'我','timestamp':'2026-11-01T10:04:00+08:00','type':'file','attachment':{'name':'清单.txt','size':32}},
        ]
        async def database(method, resource, user, **kwargs):
            self.assertEqual(kwargs['json']['message_count'],5)
            return [{'id':'example', **kwargs['json']}]
        with patch('app.main.database', database):
            response=self.client.post('/api/conversations',json={'name':'多媒体','messages':messages})
        self.assertEqual(response.status_code,201)
        saved=response.json()['messages']
        self.assertEqual([m['type'] for m in saved],['text','image','video','audio','file'])
        self.assertEqual(saved[1]['content'],'[图片]')
        self.assertEqual(saved[1]['extractedText'],'公园')
        self.assertEqual(saved[2]['content'],'[视频]')
        self.assertEqual(saved[2]['attachment']['duration'],6.5)
        self.assertEqual(saved[3]['transcript'],'公园见')
        self.assertEqual(saved[3]['attachment']['duration'],12.5)
        self.assertEqual(saved[4]['attachment']['size'],32)
        self.assertNotIn('call', saved[0])

    def test_call_summary_roundtrip_keeps_room_and_duration(self):
        app.dependency_overrides[identity] = lambda: {'id':'verified-user','headers':{}}
        messages=[
            {'sender':'我','timestamp':'2026-11-01T10:00:00+08:00','content':'周末见'},
            {'sender':'我','timestamp':'2026-11-01T10:05:00+08:00','content':'[音视频通话] 通话时长 01:02:03','call':{'outcome':'connected','durationSeconds':3723,'roomId':'42','roomType':'voice','initiator':None}},
        ]
        async def database(method, resource, user, **kwargs):
            return [{'id':'example', **kwargs['json']}]
        with patch('app.main.database', database):
            response=self.client.post('/api/conversations',json={'name':'通话','messages':messages})
        self.assertEqual(response.status_code,201)
        saved=response.json()['messages']
        self.assertNotIn('call', saved[0])
        self.assertEqual(saved[1]['call']['durationSeconds'],3723)
        self.assertEqual(saved[1]['call']['roomId'],'42')
        self.assertEqual(saved[1]['call']['outcome'],'connected')
        for extra in [{'call':{'outcome':'connected','durationSeconds':-1}},{'call':{'outcome':'connected','roomId':'0'}},{'call':{'outcome':'nope'}}]:
            message={'sender':'我','timestamp':'2026-11-01T10:00:00+08:00','content':'hi',**extra}
            self.assertEqual(self.client.post('/api/conversations',json={'name':'test','messages':[message]}).status_code,422)

    def test_rejects_invalid_media_and_empty_text(self):
        app.dependency_overrides[identity] = lambda: {'id':'verified-user','headers':{}}
        for extra in [{'content':' '},{'sender':' '},{'type':'unknown'},{'attachment':{'path':'../a.jpg'}},{'attachment':{'path':'https://example.com/a'}},{'attachment':{'size':-1}},{'attachment':{'duration':-1}},{'transcript':{}}]:
            with self.subTest(extra=extra):
                message={'sender':'我','timestamp':'2026-11-01T10:00:00+08:00','content':'hi',**extra}
                self.assertEqual(self.client.post('/api/conversations',json={'name':'test','messages':[message]}).status_code,422)

if __name__ == '__main__': unittest.main()
