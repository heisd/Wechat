"""Pinned read-only adapter. Nothing is read from WeChat until connect is called."""
from __future__ import annotations

import importlib.metadata
import tempfile
from functools import lru_cache
from pathlib import Path
from core import resolve_media_row
from reader_modules import load_reader_modules

DEPENDENCY_VERSION = '1.3.0.3'
TARGET_WECHAT_VERSION = '4.2.0.53'

def discover_wechat_accounts(search_roots: list[Path] | None = None) -> list[Path]:
    """Find local WeChat 4.x account directories containing db_storage (read-only)."""
    if search_roots is None:
        home = Path.home()
        search_roots = [
            home / 'Documents' / 'xwechat_files',
            home / 'Documents' / 'WeChat Files',
        ]
    found: list[Path] = []
    seen: set[Path] = set()
    for root in search_roots:
        if not root.is_dir():
            continue
        try:
            for child in sorted(root.iterdir()):
                if child.is_dir() and (child / 'db_storage').is_dir():
                    resolved = child.resolve()
                    if resolved not in seen:
                        seen.add(resolved)
                        found.append(resolved)
        except OSError:
            continue
    return found


class WeChatProvider:
    def __init__(self):
        self.db = None
        self.cache = None

    def connect(self, account_path: str):
        if importlib.metadata.version('wechatauto-replica') != DEPENDENCY_VERSION:
            raise RuntimeError('读取库版本不匹配，请使用随助手提供的固定版本')
        account = Path(account_path).resolve()
        if account.name == 'db_storage':
            account = account.parent
        if not (account / 'db_storage').is_dir():
            raise ValueError('请选择包含 db_storage 文件夹的微信账号目录')
        # Importing does not connect or operate WeChat. Only the DB and local
        # media methods are used, never the library's GUI/send/listen APIs.
        WeChatDB, _ = load_reader_modules()
        class IsolatedDB(WeChatDB):
            def _stable_key_dirs(self):
                return []
            def _try_other_accounts(self):
                return False
            def _load_key_cache(self, path):
                if not Path(path).resolve().is_relative_to(Path(self.workdir).resolve()):
                    return {}
                return super()._load_key_cache(path)
        self.close()
        self.cache = tempfile.TemporaryDirectory(prefix='shiyu-export-')
        try:
            self.db = IsolatedDB(db_dir=str(account.parent), account=account.name, workdir=self.cache.name)
            info = self.db.get_self_info()
            sessions = self.db.get_sessions(limit=1000)
            if not sessions:
                raise RuntimeError('未读取到会话。请检查微信是否已登录、所选账号目录及历史记录是否已迁移到电脑。')
            return info, [{'id': s['username'], 'name': self.nickname(s['username'])} for s in sessions]
        except Exception:
            self.close()
            raise

    @lru_cache(maxsize=20000)
    def nickname(self, user: str) -> str:
        return self.db.get_nickname(user)

    def messages(self, user: str, limit: int):
        return self.db.get_messages(user, limit=limit, offset=0)

    @property
    def self_id(self):
        return self.db.wxid

    def media(self, user: str, row: dict, kind: str, directory: Path):
        _, MediaDownloader = load_reader_modules()
        loader = MediaDownloader(self.db, save_dir=str(directory), image_key_scan_timeout=10)
        kwargs = {'save_dir': str(directory), 'shard': row.get('shard') or None}
        db = self.db
        original = db.get_message_row
        def get_message_row(chat, local_id, local_type=None, shard=None):
            found = original(chat, local_id, local_type=local_type, shard=shard)
            if found or local_type is None:
                return found
            try:
                candidates = db.get_message_rows_for_media(chat, local_id)
            except Exception:
                return None
            return resolve_media_row(candidates, local_type, shard)
        db.get_message_row = get_message_row
        try:
            if kind == 'image':
                return loader.download_image(user, row['local_id'], tier='best', **kwargs)
            if kind == 'video':
                downloader = getattr(loader, 'download_video', None)
                if callable(downloader):
                    return downloader(user, row['local_id'], **kwargs)
                return None
            if kind == 'audio':
                return loader.download_voice(user, row['local_id'], to_wav=True, **kwargs)
            if kind == 'file':
                return loader.download_file(user, row['local_id'], **kwargs)
        finally:
            db.get_message_row = original

    def close(self):
        self.db = None
        self.nickname.cache_clear()
        if self.cache:
            self.cache.cleanup()
            self.cache = None
