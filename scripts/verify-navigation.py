#!/usr/bin/env python3
"""Check public URL navigation without signing in or submitting account forms."""
import argparse
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url', required=True, help='Base URL of the running site')
args = parser.parse_args()
base = args.url.rstrip('/')
origin = urlsplit(base).netloc

with sync_playwright() as playwright:
    executable = os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE')
    if not executable:
        installed = sorted((Path.home() / '.cache/ms-playwright').glob('chromium-*/chrome-linux64/chrome'))
        executable = str(installed[-1]) if installed else None
    browser = playwright.chromium.launch(headless=True, **({'executable_path': executable} if executable else {}))
    for width in (1440, 390):
        context = browser.new_context(viewport={'width': width, 'height': 1000}, reduced_motion='reduce')
        context.route('**/*', lambda route: route.continue_() if urlsplit(route.request.url).netloc == origin else route.abort('blockedbyclient'))
        page = context.new_page()
        errors, bad_responses = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('response', lambda response: bad_responses.append((response.status, response.url)) if response.status >= 400 else None)

        def assert_login():
            expect(page.get_by_role('button', name='Sign in with PIN', exact=True)).to_be_visible()
            assert urlsplit(page.url).path == '/login', page.url
            assert not urlsplit(page.url).fragment, page.url

        response = page.goto(base + '/login', wait_until='networkidle')
        assert response.status == 200
        assert_login()
        page.reload(wait_until='networkidle')
        assert_login()
        page.get_by_role('button', name='Admin / manager', exact=True).click()
        page.get_by_role('button', name='Forgot password?', exact=True).click()
        expect(page.get_by_role('heading', name='Reset your password')).to_be_visible()
        assert not urlsplit(page.url).fragment
        page.get_by_role('button', name='Back to sign in', exact=True).click()
        page.get_by_role('button', name='← Back to home', exact=True).click()
        expect(page.get_by_role('heading', level=1)).to_contain_text('Big possibilities.')
        assert urlsplit(page.url).path == '/'
        assert not urlsplit(page.url).fragment
        assert page.locator('a[href^="#"]').count() == 0

        for label, target in [('The platform', 'features'), ('Built for your business', 'businesses'), ('Why Jay POS?', 'team')]:
            if width < 901:
                page.get_by_role('button', name='Open navigation', exact=True).click()
                nav = page.get_by_role('navigation', name='Mobile navigation', exact=True)
            else:
                nav = page.get_by_role('navigation', name='Main navigation', exact=True)
            nav.get_by_role('button', name=label, exact=True).click()
            expect(page.locator('#' + target)).to_be_focused()
            assert not urlsplit(page.url).fragment
            assert page.evaluate('window.scrollY') > 0

        page.locator('.landing-signin').click()
        assert_login()
        page.go_back(wait_until='networkidle')
        expect(page.get_by_role('heading', level=1)).to_contain_text('Big possibilities.')
        page.go_forward(wait_until='networkidle')
        assert_login()
        for path in ('/#login', '/login/', '/?check=preserved#login'):
            page.goto(base + path, wait_until='networkidle')
            assert_login()
            if '?check=' in path:
                assert urlsplit(page.url).query == 'check=preserved'
        for section in ('home', 'features', 'businesses', 'team', 'get-started', 'landing-content'):
            page.goto(base + '/#' + section, wait_until='networkidle')
            expect(page.get_by_role('heading', level=1)).to_contain_text('Big possibilities.')
            assert not urlsplit(page.url).fragment
            assert urlsplit(page.url).path == '/'
            expect(page.locator('#' + section)).to_be_focused()
        page.goto(base + '/', wait_until='networkidle')
        page.keyboard.press('Tab')
        expect(page.get_by_role('button', name='Skip to content', exact=True)).to_be_focused()
        page.keyboard.press('Enter')
        expect(page.locator('#landing-content')).to_be_focused()
        assert not urlsplit(page.url).fragment
        assert not errors, errors
        assert not bad_responses, bad_responses
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        print(f'{width}px: clean URLs, reloads, history, legacy bookmarks, section scrolling, reset form, and keyboard navigation passed.', flush=True)
        context.close()
    browser.close()
