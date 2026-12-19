"""Mock Neon Auth and verify the built UI without sending real emails."""
from urllib.parse import urlsplit
from playwright.sync_api import expect
from auth_browser import run_fixture

AUTH = 'https://fixture.neonauth.us-east-2.aws.neon.tech/neondb/auth'
EMAIL = 'sample@example.test'


def exercise(browser, base):
    page = browser.new_page()
    page.set_default_timeout(6000)
    logged_in = False
    calls = []
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    user = dict(id='00000000-0000-4000-8000-000000000001', email=EMAIL, name='test', emailVerified=True)
    session = dict(id='fixture', userId=user['id'], token='mock-token', expiresAt='2099-01-01T00:00:00Z')

    def mock(route):
        nonlocal logged_in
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
            logged_in = True
            return route.fulfill(json=dict(token=session['token'], user=user, redirect=False))
        if path == 'sign-up/email':
            return route.fulfill(json=dict(token=None, user=user))
        if path == 'sign-out':
            logged_in = False
        elif path == 'request-password-reset':
            if req.post_data_json['email'] != EMAIL:
                return route.fulfill(status=404, json={'code':'USER_NOT_FOUND','message':'Not found'})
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
    submit = page.locator('.submit')
    page.get_by_text('去注册').click()
    email.fill(EMAIL)
    password.fill('Example1!')
    submit.click()
    expect(page.get_by_role('status')).to_contain_text('确认邮件')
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
    assert {'cloud','sign-out','request-password-reset','reset-password','sign-up/email'} <= set(calls), calls
    assert not errors, errors
    print('Neon Auth and cloud API browser test passed')


if __name__ == '__main__':
    run_fixture(exercise, AUTH)
