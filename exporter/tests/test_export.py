import json
import tempfile
import threading
import unittest
from pathlib import Path

from core import normalize_row, write_parts, attach_file, safe_name, resolve_media_row, strip_markup
from app import export_chat

def row(kind='文本', content='周末见', **extra):
    return {'type':kind,'content':content,'create_time':1793498400,'sender_username':'wxid_me','local_id':1,'shard':'message_0.db',**extra}

class ExportTest(unittest.TestCase):
    def test_sender_timestamp_and_media_conversion(self):
        text, summary = normalize_row(row(),lambda value:'小满','wxid_me')
        self.assertEqual(text['sender'],'我')
        self.assertTrue(text['timestamp'].endswith('+00:00'))
        self.assertFalse(summary)
        image, _ = normalize_row(row('图片', '<msg><img md5="example"/></msg>',sender_username='friend'),lambda value:'小满','wxid_me')
        self.assertEqual(image['content'],'[图片]')
        self.assertEqual(image['sender'],'小满')
        audio, _ = normalize_row(row('语音','<msg><voicemsg voicelength="12500"/></msg>'),str,'wxid_me')
        self.assertEqual(audio['attachment']['duration'],12.5)
        unknown, _ = normalize_row(row(sender_username=''),lambda value:'wrong','wxid_me')
        self.assertEqual(unknown['sender'],'未知发送人')

    def test_app_cards_are_not_all_misclassified_as_files(self):
        file, _ = normalize_row(row('文件/链接/卡片','<msg><appmsg><type>6</type><title>清单.txt</title></appmsg></msg>'),str,'wxid_me')
        link, summary = normalize_row(row('文件/链接/卡片','<msg><appmsg><type>5</type><title>旅行计划</title></appmsg></msg>'),str,'wxid_me')
        self.assertEqual(file['type'],'file')
        self.assertEqual(file['attachment']['name'],'清单.txt')
        self.assertEqual(link['type'],'text')
        self.assertIn('旅行计划',link['content'])
        self.assertTrue(summary)

    def test_plain_angle_brackets_are_not_treated_as_markup(self):
        self.assertIn('周末', strip_markup('价格 < 100，周末见'))
        self.assertNotIn('擦汗', strip_markup('<emoji ' + ('x' * 2100) + '="1" desc="擦汗"></emoji>'))
        self.assertIn('周末', strip_markup('周末见 < 没有结束'))

    def test_composite_wechat_types_still_resolve_to_voice_and_image_rows(self):
        voice = {'local_type': (7 << 32) | 34, 'server_id': 9, 'shard': 'message_1.db', 'local_id': 4}
        image = {'local_type': (3 << 32) | 3, 'server_id': 8, 'shard': 'message_0.db', 'local_id': 4}
        text = {'local_type': 1, 'server_id': 1, 'shard': 'message_1.db', 'local_id': 4}
        resolved = resolve_media_row([text, image, voice], 34, 'message_1.db')
        self.assertEqual(resolved['local_type'], 34)
        self.assertEqual(resolved['server_id'], 9)
        self.assertEqual(resolve_media_row([text, image, voice], 3, None)['shard'], 'message_0.db')
        self.assertIsNone(resolve_media_row([text], 34, None))
        self.assertIsNone(resolve_media_row([{'local_type': (7 << 32) | 34, 'server_id': 0, 'shard': 'message_1.db'}], 34, None))

    def test_protocol_xml_is_stored_as_a_placeholder(self):
        emoji = '[动画表情] <msg><emoji fromusername="wxid_a" tousername="wxid_b" type="2" md5="abc" cdnurl="http://wxapp.tc.qq.com/a?x=1&amp;y=2" aeskey="secret" filekey="file"></emoji></msg>'
        sticker, summary = normalize_row(row('动画表情', emoji), str, 'wxid_me')
        self.assertTrue(summary)
        self.assertEqual(sticker['type'], 'text')
        self.assertEqual(sticker['content'], '[动画表情]')
        empty, _ = normalize_row(row('动画表情', '[动画表情]'), str, 'wxid_me')
        self.assertEqual(empty['content'], '[动画表情]')
        voip = '<msg><voipmsg type="VoIPBubbleMsg"><VoIPBubbleMsg><msg><![CDATA[通话时长 00:12]]></msg><room_type>0</room_type><red_dot>0</red_dot><inviteid>1</inviteid><memberid>2</memberid><roomid>9</roomid><roomkey>8</roomkey><duration>12</duration><timestamp>6</timestamp><identity>me</identity><business>1</business><caller>wxid_a</caller></VoIPBubbleMsg></voipmsg></msg>'
        call, _ = normalize_row(row('音视频通话', voip), str, 'wxid_me')
        self.assertNotIn('<', call['content'])
        self.assertNotIn('inviteid', call['content'])
        self.assertNotIn('aeskey', call['content'])
        self.assertTrue(call['content'].startswith('[音视频通话]'))
        self.assertIn('通话时长', call['content'])
        video, _ = normalize_row(row('视频', '<msg><videomsg playlength="3" aeskey="k" length="10"/></msg>'), str, 'wxid_me')
        self.assertEqual(video['content'], '[视频]')
        self.assertEqual(video['type'], 'text')
        image, _ = normalize_row(row('图片', 'wxid_friend:\n<msg><img md5="abc" aeskey="k"/></msg>'), str, 'wxid_me')
        self.assertEqual(image['content'], '[图片]')
        self.assertEqual(image['type'], 'image')
        self.assertNotIn('md5', image['content'])
        voice, _ = normalize_row(row('语音', '<msg><voicemsg voicelength="12500" aeskey="k"/></msg>'), str, 'wxid_me')
        self.assertEqual(voice['content'], '[语音]')
        self.assertEqual(voice['attachment']['duration'], 12.5)
        text, _ = normalize_row(row('文本', '周末见，咖啡很好喝'), str, 'wxid_me')
        self.assertEqual(text['content'], '周末见，咖啡很好喝')
        system, _ = normalize_row(row('系统消息', '你撤回了一条消息'), str, 'wxid_me')
        self.assertEqual(system['content'], '[系统消息] 你撤回了一条消息')

    def test_unknown_types_are_preserved_as_explicit_summaries(self):
        video, summary = normalize_row(row('视频','[视频]'),str,'wxid_me')
        self.assertEqual(video['type'],'text')
        self.assertIn('视频',video['content'])
        self.assertTrue(summary)
        with self.assertRaises(ValueError):
            normalize_row(row(create_time=None),str,'wxid_me')
        with self.assertRaises(ValueError):
            normalize_row(row(content='🙂'*50001),str,'wxid_me')

    def test_parts_obey_actual_utf8_file_size_and_roundtrip_every_message(self):
        records = [normalize_row(row(content='相机雨伞'*20,create_time=1793498400+n),str,'wxid_me')[0] for n in range(8)]
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            parts = write_parts(list(reversed(records)),folder,'我的聊天',max_bytes=600)
            self.assertGreater(len(parts),1)
            restored = []
            for part in parts:
                self.assertLessEqual((folder/part).stat().st_size,600)
                restored += json.loads((folder/part).read_text(encoding='utf-8'))
            self.assertEqual(restored,records)

    def test_attachment_paths_are_portable_and_duplicate_names_do_not_overwrite(self):
        with tempfile.TemporaryDirectory() as temporary:
            folder=Path(temporary)
            source=folder/'same.txt'
            source.write_text('camera',encoding='utf-8')
            a,b={'type':'file'},{'type':'file'}
            attach_file(a,source,folder,1,0,0)
            attach_file(b,source,folder,2,0,0)
            self.assertNotEqual(a['attachment']['path'],b['attachment']['path'])
            self.assertEqual(a['attachment']['path'],'media/000001/same.txt')
            self.assertEqual((folder/a['attachment']['path']).read_text(),'camera')
            self.assertNotIn('path',{'type':'file'}.get('attachment',{}))
            self.assertEqual(attach_file({'type':'file'},source,folder,3,200*1024*1024,0)[0],0)
            self.assertEqual(attach_file({'type':'file'},source,folder,3,0,1000)[0],0)
        self.assertNotIn('/',safe_name('../unsafe/name.txt'))
        self.assertTrue(safe_name('CON.txt').startswith('_'))

    def test_complete_export_counts_missing_media_and_preserves_shard(self):
        class FakeProvider:
            self_id='wxid_me'
            nickname=staticmethod(str)
            def messages(self,user,limit):
                return [row(),row('图片',local_id=7,shard='message_1.db')]
            def media(inner,user,message,kind,directory):
                self.assertEqual(message['shard'],'message_1.db')
                return None
        with tempfile.TemporaryDirectory() as temporary:
            folder, report=export_chat(FakeProvider(),'friend','小满',Path(temporary),5000,True,threading.Event(),lambda text:None)
            self.assertEqual(report['status'],'complete')
            self.assertEqual(report['message_count'],2)
            self.assertEqual(len(report['missing_attachments']),1)
            self.assertEqual(json.loads((folder/report['files'][0]).read_text(encoding='utf-8'))[1]['type'],'image')
            self.assertTrue((folder/'导出说明.txt').is_file())

    def test_cancelled_export_never_claims_to_be_complete(self):
        class FakeProvider:
            def messages(self,*args):return [row()]
        cancelled=threading.Event()
        cancelled.set()
        with tempfile.TemporaryDirectory() as temporary:
            with self.assertRaises(RuntimeError):
                export_chat(FakeProvider(),'friend','小满',Path(temporary),10,True,cancelled,lambda text:None)
            report=next(Path(temporary).rglob('导出报告.json'))
            self.assertEqual(json.loads(report.read_text(encoding='utf-8'))['status'],'incomplete')

if __name__ == '__main__':
    unittest.main()
