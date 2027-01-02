"""Windows 桌面入口；启动和界面自检均不会访问微信。"""
from __future__ import annotations

import argparse
import json
import os
import queue
import sys
import tempfile
import threading
import tkinter as tk
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

from core import normalize_row, attach_file, write_parts, safe_name, MAX_MESSAGES
from provider import WeChatProvider, TARGET_WECHAT_VERSION, discover_wechat_accounts

VERSION = '0.2.0'
ALL_MEDIA_KINDS = frozenset({'image', 'video', 'audio', 'file'})


def export_chat(
    provider,
    user,
    name,
    parent,
    limit,
    include_media,
    cancelled,
    progress,
    *,
    media_kinds: set[str] | frozenset[str] | None = None,
    media_only: bool = False,
):
    rows = provider.messages(user, limit)
    if not rows:
        raise ValueError('没有读取到消息；请先通过微信把手机历史记录迁移到电脑')
    selected_kinds = ALL_MEDIA_KINDS if media_kinds is None else frozenset(media_kinds)
    folder = Path(tempfile.mkdtemp(prefix=safe_name(name)[:40] + '-', dir=parent))
    messages, missing, summaries = [], [], 0
    total_bytes = count = 0
    media_counts = {'image': 0, 'video': 0, 'audio': 0, 'file': 0}
    try:
        with tempfile.TemporaryDirectory(prefix='shiyu-media-') as staging:
            for index, row in enumerate(rows, 1):
                if cancelled.is_set():
                    raise RuntimeError('导出已取消，已写入的部分附件保留在输出目录')
                message, summary = normalize_row(row, provider.nickname, provider.self_id)
                if media_only and message['type'] not in selected_kinds:
                    continue
                summaries += summary
                if message['type'] != 'text':
                    want = include_media and message['type'] in selected_kinds
                    reason = None if want else '未勾选该媒体类型'
                    if want:
                        try:
                            if count >= 1000 or total_bytes >= 200 * 1024 * 1024:
                                reason = '达到附件总量上限，未打包'
                            else:
                                work = Path(staging) / f'{index:06d}'
                                work.mkdir()
                                media = provider.media(user, row, message['type'], work)
                                if media:
                                    used, reason = attach_file(message, Path(media), folder, index, total_bytes, count)
                                    if reason is None:
                                        total_bytes += used
                                        count += 1
                                        media_counts[message['type']] = media_counts.get(message['type'], 0) + 1
                                else:
                                    reason = '本机缺少附件或无法解码，可在微信中查看或播放后重试'
                        except Exception as exc:
                            reason = '附件提取失败：' + type(exc).__name__
                    if reason:
                        missing.append({'message': index, 'type': message['type'], 'reason': reason})
                messages.append(message)
                if index % 20 == 0 or index == len(rows):
                    progress(
                        f'正在整理 {index} / {len(rows)} 条；已保存 {count} 个媒体'
                        f'（图片 {media_counts["image"]} / 视频 {media_counts["video"]} / 语音 {media_counts["audio"]} / 文件 {media_counts["file"]}）'
                    )
        if cancelled.is_set():
            raise RuntimeError('导出已取消')
        if not messages:
            raise ValueError('当前会话中没有匹配所选媒体类型（图片/视频/语音/文件）的记录')
        parts = write_parts(messages, folder, name)
        report = {
            'status': 'complete',
            'name': name,
            'version': VERSION,
            'mode': 'media_only' if media_only else 'full',
            'selected_media_kinds': sorted(selected_kinds),
            'message_count': len(messages),
            'requested_latest_limit': limit,
            'files': parts,
            'attachment_count': count,
            'attachment_counts': media_counts,
            'attachment_bytes': total_bytes,
            'summary_message_count': summaries,
            'missing_attachments': missing,
            'note': '仅包含电脑本地已有的消息和已缓存媒体；图片、视频、语音、文件已按 media/images、media/videos、media/voices、media/files 分类整理，可直接导入拾语网页播放与预览。',
        }
        (folder / '导出说明.txt').write_text(
            '拾语导入步骤\n\n'
            '1. 回到拾语网页，选择本目录中的一个 JSON 文件。\n'
            '2. 点击“关联附件文件夹”，选择本导出目录（保留 media/images、media/videos、media/voices、media/files 结构）。\n'
            '3. 关联后即可在网页聊天记录与回忆相册中直接查看图片、播放视频和语音。\n'
            '4. 如有多个 JSON 分卷，请分别导入分析。\n\n'
            '导出报告.json 中列出了按类型统计的媒体数量及缺失详情；手机中尚未迁移到电脑的消息不会出现在这里。\n',
            encoding='utf-8',
        )
    except Exception as exc:
        report = {'status': 'incomplete', 'processed_messages': len(messages), 'error': type(exc).__name__, 'note': '任务未完成，此目录不是完整导出结果，请重新导出。'}
        (folder / '导出报告.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        raise RuntimeError(f'{exc}\n未完成目录：{folder}') from exc
    (folder / '导出报告.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return folder, report


class ExporterApp:
    def __init__(self, root):
        self.root = root
        self.provider = WeChatProvider()
        self.executor = ThreadPoolExecutor(max_workers=1)
        self.events = queue.Queue()
        self.cancelled = threading.Event()
        self.future = None
        self.last_folder = None
        self.sessions = []
        root.title(f'拾语 · 微信聊天与媒体导出助手 {VERSION}')
        root.geometry('960x760')
        root.minsize(800, 640)
        style = ttk.Style(root)
        style.theme_use('clam')
        style.configure('.', font=('Microsoft YaHei UI', 10))
        style.configure('Accent.TButton', background='#6d55cf', foreground='white', padding=9)
        style.configure('TButton', padding=7)
        style.configure('Title.TLabel', font=('Microsoft YaHei UI', 20, 'bold'), foreground='#231d3b')
        frame = ttk.Frame(root, padding=24)
        frame.pack(fill='both', expand=True)
        ttk.Label(frame, text='把我们的故事，带到拾语', style='Title.TLabel').pack(anchor='w')
        ttk.Label(frame, text=f'Windows 版 {VERSION} · 支持图片 / 视频 / 语音 / 文件一键导出 · 适配目标：微信 {TARGET_WECHAT_VERSION}', wraplength=860).pack(anchor='w', pady=(8, 12))
        ttk.Label(frame, text='连接后只读取你选择的本机账号和会话；解密缓存位于临时目录，退出时清理。语音自动转 WAV，图片/视频/语音按分类目录整理，导入网页即可直接播放。', wraplength=860, foreground='#5c5770').pack(anchor='w', pady=(0, 16))
        self.account = tk.StringVar()
        self.output = tk.StringVar(value=str(Path.home() / 'Desktop'))
        self.limit = tk.StringVar(value='5000')
        self.export_images = tk.BooleanVar(value=True)
        self.export_videos = tk.BooleanVar(value=True)
        self.export_voices = tk.BooleanVar(value=True)
        self.export_files = tk.BooleanVar(value=True)
        self.status = tk.StringVar(value='请选择包含 db_storage 的微信账号目录（或点击自动查找），然后连接。')
        self.controls = []
        self.path_row(frame, '微信账号目录', self.account, self.choose_account, extra=('自动查找', self.auto_discover))
        self.path_row(frame, '导出保存位置', self.output, self.choose_output)
        toolbar = ttk.Frame(frame)
        toolbar.pack(fill='x', pady=10)
        connect = ttk.Button(toolbar, text='连接我的微信', command=self.connect, style='Accent.TButton')
        connect.pack(side='left')
        self.controls.append(connect)
        ttk.Label(toolbar, text='读取最近').pack(side='left', padx=(18, 6))
        limit = ttk.Combobox(toolbar, textvariable=self.limit, values=['500', '1000', '5000', '10000', '50000'], width=8, state='readonly')
        limit.pack(side='left')
        self.controls.append(limit)
        ttk.Label(toolbar, text='条消息').pack(side='left', padx=6)
        media_bar = ttk.Frame(frame)
        media_bar.pack(fill='x', pady=(0, 10))
        ttk.Label(media_bar, text='一键导出媒体：').pack(side='left')
        for label, var in [('图片', self.export_images), ('视频', self.export_videos), ('语音（转 WAV）', self.export_voices), ('文件', self.export_files)]:
            chk = ttk.Checkbutton(media_bar, text=label, variable=var)
            chk.pack(side='left', padx=(4, 10))
            self.controls.append(chk)
        row = ttk.Frame(frame)
        row.pack(fill='x', pady=(0, 12))
        ttk.Label(row, text='选择会话').pack(side='left', padx=(0, 12))
        self.chats = ttk.Combobox(row, state='disabled')
        self.chats.pack(side='left', fill='x', expand=True)
        self.preview_button = ttk.Button(row, text='预览最近 20 条', command=self.preview, state='disabled')
        self.preview_button.pack(side='left', padx=(12, 0))
        tree_frame = ttk.Frame(frame)
        tree_frame.pack(fill='both', expand=True)
        self.tree = ttk.Treeview(tree_frame, columns=('time', 'sender', 'type', 'content'), show='headings', height=11)
        for key, title, width in [('time', '时间', 150), ('sender', '发送人', 100), ('type', '类型', 65), ('content', '内容预览', 470)]:
            self.tree.heading(key, text=title)
            self.tree.column(key, width=width, minwidth=45)
        scroll = ttk.Scrollbar(tree_frame, orient='vertical', command=self.tree.yview)
        self.tree.configure(yscrollcommand=scroll.set)
        self.tree.pack(side='left', fill='both', expand=True)
        scroll.pack(side='right', fill='y')
        bottom = ttk.Frame(frame)
        bottom.pack(fill='x', pady=(16, 10))
        self.export_button = ttk.Button(bottom, text='一键导出聊天与媒体', command=lambda: self.export(media_only=False), style='Accent.TButton', state='disabled')
        self.export_button.pack(side='left')
        self.media_only_button = ttk.Button(bottom, text='仅一键导出图片/视频/语音', command=lambda: self.export(media_only=True), state='disabled')
        self.media_only_button.pack(side='left', padx=(10, 0))
        self.cancel_button = ttk.Button(bottom, text='取消任务', command=self.cancelled.set, state='disabled')
        self.cancel_button.pack(side='left', padx=10)
        self.open_button = ttk.Button(bottom, text='打开导出目录', command=self.open_folder, state='disabled')
        self.open_button.pack(side='left')
        ttk.Label(frame, textvariable=self.status, wraplength=860, foreground='#5c5770').pack(anchor='w')
        root.protocol('WM_DELETE_WINDOW', self.close)
        root.after(100, self.poll)

    def path_row(self, parent, label, value, choose, extra=None):
        row = ttk.Frame(parent)
        row.pack(fill='x', pady=5)
        ttk.Label(row, text=label, width=14).pack(side='left')
        entry = ttk.Entry(row, textvariable=value)
        entry.pack(side='left', fill='x', expand=True)
        button = ttk.Button(row, text='选择文件夹', command=choose)
        button.pack(side='left', padx=(10, 0))
        self.controls.extend([entry, button])
        if extra:
            extra_label, extra_cmd = extra
            extra_btn = ttk.Button(row, text=extra_label, command=extra_cmd)
            extra_btn.pack(side='left', padx=(8, 0))
            self.controls.append(extra_btn)

    def auto_discover(self):
        accounts = discover_wechat_accounts()
        if not accounts:
            messagebox.showinfo('未找到微信目录', '未在常见文档目录中找到包含 db_storage 的微信账号目录，请在微信设置中查看文件存储位置后手动选择。')
            return
        self.account.set(str(accounts[0]))
        self.status.set(f'已发现 {len(accounts)} 个微信账号目录，已填入：{accounts[0]}')

    def choose_account(self):
        path = filedialog.askdirectory(title='选择包含 db_storage 的微信账号目录')
        if path:
            self.account.set(path)

    def choose_output(self):
        path = filedialog.askdirectory(title='选择导出保存位置')
        if path:
            self.output.set(path)

    def selected(self):
        index = self.chats.current()
        return self.sessions[index] if 0 <= index < len(self.sessions) else None

    def selected_media_kinds(self) -> set[str]:
        kinds = set()
        if self.export_images.get():
            kinds.add('image')
        if self.export_videos.get():
            kinds.add('video')
        if self.export_voices.get():
            kinds.add('audio')
        if self.export_files.get():
            kinds.add('file')
        return kinds

    def start(self, job, done):
        self.cancelled.clear()
        for control in self.controls:
            control.configure(state='disabled')
        for control in (self.chats, self.preview_button, self.export_button, self.media_only_button):
            control.configure(state='disabled')
        self.cancel_button.configure(state='normal')
        self.status.set('正在本机处理，请稍候…')
        self.done = done
        self.future = self.executor.submit(job)

    def connect(self):
        account = self.account.get().strip()
        if not account:
            messagebox.showinfo('选择目录', '在微信设置中打开存储位置，选择其中包含 db_storage 的账号目录。')
            return
        self.sessions = []
        self.chats.set('')
        self.tree.delete(*self.tree.get_children())
        self.start(lambda: self.provider.connect(account), self.connected)

    def connected(self, result):
        info, self.sessions = result
        self.chats.configure(values=[s['name'] + '  ·  ' + s['id'] for s in self.sessions])
        self.chats.current(0)
        self.status.set(f'已连接：{info.get("nick_name") or info.get("username")}。请选择会话，预览或一键导出图片/视频/语音。')

    def preview(self):
        selected = self.selected()
        if not selected:
            return
        def job():
            return [normalize_row(r, self.provider.nickname, self.provider.self_id)[0] for r in self.provider.messages(selected['id'], 20)]
        def done(messages):
            self.tree.delete(*self.tree.get_children())
            for message in reversed(messages):
                stamp = datetime.fromisoformat(message['timestamp']).astimezone().strftime('%Y-%m-%d %H:%M')
                self.tree.insert('', 'end', values=(stamp, message['sender'], message['type'], message['content'].replace('\n', ' ')[:150]))
            self.status.set(f'预览 {len(messages)} 条；导出会读取最近 {self.limit.get()} 条以内的记录。')
        self.start(job, done)

    def export(self, *, media_only: bool = False):
        selected = self.selected()
        if not selected:
            return
        parent = Path(self.output.get()).expanduser()
        if not parent.is_dir():
            messagebox.showinfo('选择保存位置', '请选择一个已存在的保存文件夹。')
            return
        limit = int(self.limit.get())
        if not 1 <= limit <= MAX_MESSAGES:
            return
        kinds = self.selected_media_kinds()
        if media_only and not kinds:
            messagebox.showinfo('选择媒体类型', '请至少勾选一种要导出的媒体类型（图片、视频、语音或文件）。')
            return
        include_media = bool(kinds)
        def job():
            return export_chat(
                self.provider,
                selected['id'],
                selected['name'],
                parent,
                limit,
                include_media,
                self.cancelled,
                self.events.put,
                media_kinds=kinds,
                media_only=media_only,
            )
        def done(result):
            self.last_folder, report = result
            self.open_button.configure(state='normal')
            counts = report.get('attachment_counts', {})
            self.status.set(
                f'完成：{report["message_count"]} 条消息，已导出 {report["attachment_count"]} 个媒体'
                f'（图片 {counts.get("image", 0)} / 视频 {counts.get("video", 0)} / 语音 {counts.get("audio", 0)} / 文件 {counts.get("file", 0)}），'
                f'{len(report["missing_attachments"])} 个缺失或未打包。导出目录：{self.last_folder}'
            )
            messagebox.showinfo(
                '导出完成',
                f'已生成 {len(report["files"])} 个可直接导入拾语的 JSON 文件。\n'
                f'图片/视频/语音已分类保存至 media 子目录，导入网页后可直接播放。\n'
                f'缺失详情见“导出报告.json”。\n\n{self.last_folder}',
            )
        self.start(job, done)

    def poll(self):
        while not self.events.empty():
            self.status.set(self.events.get_nowait())
        if self.future is not None and self.future.done():
            future, self.future = self.future, None
            try:
                self.done(future.result())
            except Exception as exc:
                self.status.set('任务未完成：' + str(exc))
                messagebox.showerror('任务未完成', str(exc))
            for control in self.controls:
                control.configure(state='readonly' if isinstance(control, ttk.Combobox) else 'normal')
            connected = bool(self.sessions and self.provider.db)
            self.chats.configure(state='readonly' if connected else 'disabled')
            for button in (self.preview_button, self.export_button, self.media_only_button):
                button.configure(state='normal' if connected else 'disabled')
            self.cancel_button.configure(state='disabled')
        self.root.after(100, self.poll)

    def open_folder(self):
        if self.last_folder:
            os.startfile(str(self.last_folder))

    def close(self):
        if self.future is not None:
            self.cancelled.set()
            self.status.set('正在停止任务；当前数据库或附件读取完成后可退出。')
            return
        self.provider.close()
        self.executor.shutdown(wait=False, cancel_futures=True)
        self.root.destroy()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--self-test', action='store_true', help='只检查界面与依赖，不读取微信')
    args = parser.parse_args()
    # Windowed PyInstaller applications do not supply stdout/stderr. The
    # dependency prints diagnostics there, so give it a private null stream.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, 'w')
    if sys.stderr is None:
        sys.stderr = open(os.devnull, 'w')
    root = tk.Tk()
    if args.self_test:
        root.withdraw()
    app = ExporterApp(root)
    if args.self_test:
        import importlib.metadata
        from reader_modules import load_reader_modules
        WeChatDB, MediaDownloader = load_reader_modules()
        assert importlib.metadata.version('wechatauto-replica') == '1.3.0.3'
        assert all(callable(getattr(WeChatDB, key, None)) for key in ['get_messages', 'get_sessions', 'get_nickname'])
        assert all(callable(getattr(MediaDownloader, key, None)) for key in ['download_image', 'download_video', 'download_voice', 'download_file'])
        root.update_idletasks()
        app.close()
        return
    root.mainloop()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        if '--self-test' in sys.argv:
            import traceback
            Path('shiyu-self-test-error.txt').write_text(traceback.format_exc(), encoding='utf-8')
            sys.exit(1)
        raise
