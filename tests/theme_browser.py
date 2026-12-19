"""Run python3 tests/theme_browser.py after npm run build with Playwright and Chromium."""
import shutil
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect


class Static(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory='dist', **kwargs)

    def do_GET(self):
        if self.path == '/download':
            self.path = '/index.html'
        super().do_GET()

    def log_message(self, *args):
        pass


def exercise(browser, url):
    page = browser.new_context(color_scheme='light', viewport={'width': 1360, 'height': 900}).new_page()
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(url)
    root = page.locator('html')
    picker = page.locator('.theme-picker')
    dialog = page.get_by_role('dialog')

    def choose(label):
        picker.click()
        dialog.get_by_role('button', name=label, exact=True).click()
        expect(dialog).to_be_hidden()
        expect(picker).to_have_accessible_name('切换主题，当前' + label)

    expect(root).to_have_attribute('data-theme', 'light')
    page.emulate_media(color_scheme='dark')
    expect(root).to_have_attribute('data-theme', 'dark')
    choose('浅色')
    expect(root).to_have_attribute('data-theme', 'light')
    choose('深色')
    page.emulate_media(color_scheme='light')
    expect(root).to_have_attribute('data-theme', 'dark')
    def style(selector, prop):
        return page.locator(selector).first.evaluate('(el, prop) => getComputedStyle(el)[prop]', prop)

    headings, captions, bodies = set(), set(), set()
    backgrounds, bars, words = set(), set(), set()
    for label in ['海盐蓝', '松林绿', '桃花粉', '琥珀橙', '星夜紫']:
        choose(label)
        headings.add(style('h1', 'color'))
        captions.add(style('.page-title p', 'color'))
        bodies.add(style('html', 'color'))
        assert ('Serif' in style('.story b', 'fontFamily')) == (label in ['松林绿', '琥珀橙', '星夜紫'])
        backgrounds.add(root.evaluate('el => getComputedStyle(el).backgroundColor'))
        bars.add(page.locator('.bars i').first.evaluate('el => getComputedStyle(el).backgroundImage'))
        words.add(page.locator('.word-cloud button').first.evaluate('el => getComputedStyle(el).color'))
    assert len(headings) == len(captions) == len(bodies) == 5
    assert len(backgrounds) == len(bars) == len(words) == 5
    page.reload()
    expect(root).to_have_attribute('data-palette', 'night')
    expect(root).to_have_attribute('data-theme', 'dark')
    page.locator('nav button').filter(has_text='聊天记录').click()
    assert style('.message-row p', 'fontSize') == '16px'
    assert 'Serif' in style('.message-row p', 'fontFamily')
    picker.click()
    dialog.get_by_role('button', name='黑体', exact=True).click()
    assert 'Sans' in style('.font-preview', 'fontFamily')
    assert 'Sans' in style('.message-row p', 'fontFamily')
    page.keyboard.press('Escape')
    page.reload()
    expect(root).to_have_attribute('data-font', 'sans')
    assert 'Sans' in style('h1', 'fontFamily')
    page.locator('nav button').filter(has_text='回忆手记').click()
    page.locator('.calendar').first.wait_for()
    other = page.context.new_page()
    other.goto(url + '/download')
    expect(other.locator('html')).to_have_attribute('data-palette', 'night')
    page.set_viewport_size({'width': 320, 'height': 740})
    picker.click()
    expect(dialog).to_be_visible()
    assert dialog.evaluate('el => el.scrollWidth <= el.clientWidth')
    assert page.locator('header').evaluate('el => el.scrollWidth <= el.clientWidth')
    dialog.get_by_role('button', name='宋体', exact=True).click()
    expect(other.locator('html')).to_have_attribute('data-font', 'serif')
    dialog.get_by_role('button', name='随主题', exact=True).click()
    expect(other.locator('html')).to_have_attribute('data-font', 'auto')
    page.keyboard.press('Escape')
    expect(dialog).to_be_hidden()
    choose('松林绿')
    expect(other.locator('html')).to_have_attribute('data-palette', 'pine')
    choose('跟随系统')
    page.emulate_media(color_scheme='dark')
    expect(root).to_have_attribute('data-theme', 'dark')
    assert not errors, errors
    print('8 themes, typography, charts, reload, system changes, mobile dialog and cross-tab sync passed')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        exercise(pw.chromium.launch(executable_path=shutil.which('chromium')),
                 f'http://127.0.0.1:{server.server_port}')
        server.shutdown()
