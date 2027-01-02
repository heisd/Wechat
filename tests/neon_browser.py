"""Mock Neon Auth (including 6-digit email OTP verification) and verify the built UI without sending real emails."""
from urllib.parse import urlsplit
from playwright.sync_api import expect
from auth_browser import run_fixture

AUTH = 'https://fixture.neonauth.us-east-2.aws.neon.tech/neondb/auth'
EMAIL = 'sample@example.test'


def exercise(browser, base):
    page = browser.new_page()
    page.set_default_timeout(6000)
    logged_in = False
    verified = False
    resend_attempts = 0
    calls = []
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    user = dict(id='00000000-0000-4000-8000-000000000001', email=EMAIL, name='test', emailVerified=True)
    session = dict(id='fixture', userId=user['id'], token='mock-token', expiresAt='2099-01-01T00:00:00Z')

    def mock(route):
        nonlocal logged_in, verified, resend_attempts
        req = route.request
        if req.url.startswith(base + '/api/'):
            assert req.headers.get('authorization') == 'Bearer mock-token'
            calls.append('cloud')
            return route.fulfill(json=[])
        if req.url.startswith(base + '/'):
            return route.continue_()
        if not req.url.startswith(AUTH + '/'):
            errors.append('unexpected host')
            return route.abort()
        path = urlsplit(req.url).path.split('/auth/')[1]
        calls.append(path)
        if path == 'get-session':
            if logged_in:
                return route.fulfill(json=dict(session=session, user=user))
            return route.fulfill(body='null', content_type='application/json')
        if path == 'sign-in/email':
            if not verified:
                return route.fulfill(status=403, json={'code': 'EMAIL_NOT_VERIFIED', 'message': 'Email not verified'})
            logged_in = True
            return route.fulfill(json=dict(token=session['token'], user=user, redirect=False))
        if path == 'sign-up/email':
            verified = False
            logged_in = False
            return route.fulfill(json=dict(token=None, user=user))
        if path == 'email-otp/send-verification-otp':
            assert req.post_data_json == {'email': EMAIL, 'type': 'email-verification'}
            resend_attempts += 1
            if resend_attempts == 1:
                return route.fulfill(status=429, json={'code': 'TOO_MANY_REQUESTS', 'message': 'Too many requests'})
            return route.fulfill(json=dict(success=True))
        if path == 'email-otp/verify-email':
            assert req.post_data_json['email'] == EMAIL
            if req.post_data_json['otp'] != '123456':
                return route.fulfill(status=400, json={'code': 'INVALID_OTP', 'message': 'Invalid OTP'})
            verified = True
            logged_in = True
            return route.fulfill(json=dict(status=True, token=session['token'], user=user))
        if path == 'sign-out':
            logged_in = False
        elif path == 'request-password-reset':
            if req.post_data_json['email'] != EMAIL:
                return route.fulfill(status=404, json={'code': 'USER_NOT_FOUND', 'message': 'Not found'})
            assert req.post_data_json['redirectTo'] == base + '/reset-password'
        elif path == 'reset-password':
            if req.post_data_json['token'] == 'expired':
                return route.fulfill(status=400, json={'code': 'INVALID_TOKEN', 'message': 'Expired'})
            assert req.post_data_json['token'] == 'sample'
            assert req.post_data_json['newPassword'] == 'Example2!'
        else:
            errors.append(path)
        return route.fulfill(json=dict(success=True))

    page.route('**/*', mock)
    page.goto(base)
    email = page.locator('#login-email')
    password = page.locator('#login-password')
    otp = page.locator('#verify-otp')
    submit = page.locator('.submit')

    # 1. Sign up screen exposes direct OTP entry, and signup enters 6-digit OTP verify screen
    page.get_by_text('去注册').click()
    page.locator('.enter-verify').wait_for()
    email.fill(EMAIL)
    password.fill('Example1!')
    submit.click()
    otp.wait_for()
    expect(page.get_by_role('status')).to_contain_text('验证码')
    otp.fill('000000')
    submit.click()
    expect(page.get_by_role('alert')).to_contain_text('验证码有误')
    page.locator('.resend').click()
    expect(page.get_by_role('alert')).to_contain_text('请求过于频繁，请稍后再试。')
    page.locator('.resend').click()
    expect(page.get_by_role('status')).to_contain_text('重新发送')
    otp.fill('123456')
    submit.click()
    page.locator('.shell').wait_for()

    # 2. Sign out, then login while unverified -> enters verify screen -> verify -> workspace
    page.locator('.profile').click()
    email.wait_for()
    verified = False
    email.fill(EMAIL)
    password.fill('Example1!')
    submit.click()
    otp.wait_for()
    expect(page.get_by_role('status')).to_contain_text('尚未验证')
    otp.fill('123456')
    submit.click()
    page.locator('.shell').wait_for()
    page.locator('.profile').click()
    email.wait_for()

    # 3. Password recovery flow remains intact
    page.locator('.forgot').click()
    email.fill('missing@example.test')
    submit.click()
    expect(page.get_by_role('status')).to_contain_text('如果')
    generic = page.get_by_role('status').inner_text()
    email.fill(EMAIL)
    submit.click()
    expect(page.get_by_role('status')).to_contain_text('如果')
    expect(submit).to_be_enabled()
    assert page.get_by_role('status').inner_text() == generic
    page.goto(base + '/reset-password?error=INVALID_TOKEN')
    expect(page.get_by_role('alert')).to_contain_text('过期')
    page.goto(base + '/reset-password?token=expired')
    password.fill('Example2!')
    page.locator('#confirmation').fill('Example2!')
    submit.click()
    expect(page.get_by_role('alert')).to_contain_text('过期')
    expect(password).to_have_count(0)
    page.goto(base + '/reset-password?token=sample')
    password.fill('Example2!')
    assert '?' not in page.url
    page.locator('#confirmation').fill('Example2!')
    submit.click()
    email.wait_for()
    email.fill(EMAIL)
    password.fill('Example2!')
    submit.click()
    page.locator('.shell').wait_for()
    page.locator('nav button').filter(has_text='云端空间').click()
    page.locator('.cloud-panel').wait_for()
    page.locator('.profile').click()
    email.wait_for()
    assert {
        'cloud', 'sign-out', 'request-password-reset', 'reset-password',
        'sign-up/email', 'email-otp/send-verification-otp', 'email-otp/verify-email',
    } <= set(calls), calls
    assert not errors, errors
    print('Neon Auth OTP signup/verify/resend/unverified-login, recovery, and cloud API test passed')


if __name__ == '__main__':
    run_fixture(exercise, AUTH)
