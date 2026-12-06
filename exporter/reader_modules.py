"""Load the pinned library's DB/media submodules without its GUI entry point.

The upstream package initializer imports unrelated automation features. A
namespace package lets this application load only the two local reader modules,
so UI automation, OpenCV, OCR runtimes and ffmpeg need not ship in our reader.
The dependency's source is unmodified and its license remains in the package.
"""
import importlib.util
import sys
import types

def load_reader_modules():
    if 'wechatauto' not in sys.modules:
        spec = importlib.util.find_spec('wechatauto')
        if spec is None or not spec.submodule_search_locations:
            raise RuntimeError('本地读取依赖缺失，请重新安装导出助手')
        package = types.ModuleType('wechatauto')
        package.__path__ = list(spec.submodule_search_locations)
        package.__package__ = 'wechatauto'
        package.__spec__ = spec
        package.__file__ = spec.origin
        sys.modules['wechatauto'] = package
    from wechatauto.db import WeChatDB
    from wechatauto.media import MediaDownloader
    return WeChatDB, MediaDownloader
