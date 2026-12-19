"""Run from the repository root with Python Playwright and Chromium installed."""
import os
import shutil
import subprocess
import tempfile
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

AUTH = 'https://fixture.supabase.co'
USER = {'id': 'fixture', 'email': 'reader@example.test'}
SESSION = dict(access_token='ordinary', refresh_token='fixture-refresh',
               expires_in=3600, token_type='bearer', user=USER)
LINK = '#access_token=recovery&refresh_token=fixture&expires_in=3600&token_type=bearer&type=recovery'


class Static(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith('/assets/'):
            self.path = '/index.html'
        super().do_GET()

    def log_message(self, *args):
        pass


def exercise(browser, base):
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.set_default_timeout(5000)
    errors, mail, updates, logouts = [], [], [], []
    page.on('pageerror', lambda exc: errors.append(str(exc)))

    def mock(route):
        req = route.request
        url = urlsplit(req.url)
        if req.url.startswith(base + '/'):
            return route.continue_()
        if not req.url.startswith(AUTH + '/auth/v1/'):
            errors.append(req.url)
            return route.abort()
        action = url.path.split('/')[-1]
        bearer = req.headers.get('authorization')
        if action == 'signup':
            return route.fulfill(json=USER)
        if action == 'token':
            expected = updates[-1][1] if updates else 'fakePass1'
            if req.post_data_json.get('password') != expected:
                return route.fulfill(status=400, json={'code': 'invalid_credentials'})
            return route.fulfill(json=SESSION)
        if action == 'recover':
            if req.post_data_json['email'] != USER['email']:
                return route.fulfill(status=404, json={'code': 'user_not_found'})
            mail.append(parse_qs(url.query)['redirect_to'][0] + LINK)
            return route.fulfill(json={})
        if action == 'user':
            if bearer not in ['Bearer ordinary', 'Bearer recovery']:
                return route.fulfill(status=401, json={'code': 'bad_jwt'})
            if req.method == 'PUT':
                if req.post_data_json['password'] == 'expiredTest':
                    return route.fulfill(status=401, json={'code': 'session_not_found'})
                updates.append((bearer, req.post_data_json['password']))
            return route.fulfill(json=USER)
        if action == 'logout':
            if not logouts:
                logouts.append('failed')
                return route.fulfill(status=400, json={'code': 'test_error'})
            logouts.append(bearer)
            return route.fulfill(status=204)
        errors.append(action)
        return route.abort()

    page.route('**/*', mock)
    email = page.locator('#login-email')
    password = page.locator('#login-password')
    submit = page.locator('.submit')
    alert = page.locator('[role=alert]')
    status = page.locator('[role=status]')
    shell = page.locator('.shell')
    for path in ['/download', '/']:
        page.goto(base + path)
        email.wait_for()
        assert not shell.count()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    email.fill(USER['email'])
    password.fill('wrong')
    submit.click()
    assert '注册' in alert.inner_text()
    page.get_by_text('去注册').click()
    assert email.input_value() == USER['email'] and not password.input_value()
    password.fill('fakePass1')
    submit.click()
    assert '确认邮件' in status.inner_text()
    page.locator('.forgot').click()
    email.fill('unknown@example.test')
    submit.click()
    message = status.inner_text()
    email.fill(USER['email'])
    submit.click()
    page.wait_for_function("!document.querySelector('.submit').disabled")
    assert message == status.inner_text() and '如果' in message
    reset = base + '/reset-password'
    assert mail == [reset + LINK]
    page.get_by_text('返回登录').click()
    password.fill('fakePass1')
    submit.click()
    shell.wait_for()
    page.reload()
    shell.wait_for()
    for fragment in ['', '#error=access_denied&error_code=otp_expired',
                     LINK + '&expires_at=1',
                     LINK.replace('type=recovery', 'type=signup'),
                     LINK.replace('access_token=recovery', 'access_token=invalid')]:
        page.goto(reset + fragment)
        assert '已过期' in alert.inner_text()
        assert not shell.count() and not password.count() and page.url == reset
        page.goto(base)
        shell.wait_for()
    page.goto(mail[0])
    page.locator('#confirmation').wait_for()
    assert page.url == reset and not shell.count()
    assert 'recovery' not in page.evaluate('JSON.stringify(localStorage)')
    password.fill('expiredTest')
    page.locator('#confirmation').fill('expiredTest')
    submit.click()
    assert '已过期' in alert.inner_text() and not password.count()
    page.goto(base)
    shell.wait_for()
    page.goto(mail[0])
    password.fill('newFake2')
    page.locator('#confirmation').fill('different')
    submit.click()
    assert '不一致' in alert.inner_text() and not updates
    page.locator('#confirmation').fill('newFake2')
    submit.click()
    assert '退出会话失败' in alert.inner_text() and not shell.count()
    page.get_by_text('退出并重新登录').click()
    email.wait_for()
    assert '密码已更新' in status.inner_text() and not shell.count()
    assert updates == [('Bearer recovery', 'newFake2')]
    assert 'Bearer recovery' in logouts
    email.fill(USER['email'])
    password.fill('fakePass1')
    submit.click()
    assert '密码有误' in alert.inner_text() and not shell.count()
    password.fill('newFake2')
    submit.click()
    shell.wait_for()
    page.set_viewport_size({'width': 1280, 'height': 800})
    page.locator('.profile').click()
    email.wait_for()
    assert not shell.count() and not errors, errors
    print('Login, registration, simulated recovery mail, invalid links, reset and logout passed')


def run_fixture(test, neon_url=''):
    with tempfile.TemporaryDirectory() as out:
        subprocess.run(['node_modules/.bin/vite', 'build', '--outDir', out], check=True,
                       env=dict(os.environ, VITE_NEON_AUTH_URL=neon_url, VITE_SUPABASE_URL=AUTH, VITE_SUPABASE_ANON_KEY='fixture'))
        previous = os.getcwd()
        os.chdir(out)
        with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server, sync_playwright() as pw:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            test(pw.chromium.launch(executable_path=shutil.which('chromium')),
                     f'http://127.0.0.1:{server.server_port}')
            server.shutdown()
        os.chdir(previous)


if __name__ == '__main__':
    run_fixture(exercise)
