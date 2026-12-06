import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studioSignIn } from '../src/hub/auramenu-view.js';

test('AuraHub sends users to the canonical Studio via fresh PKCE handoff', () => {
  for (const origin of ['https://auramenu.space', 'https://staging.auramenu.space', 'https://auramenu-staging.example.workers.dev']) {
    const url = new URL(studioSignIn(origin + '/studio.html', 'ar'));
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/signin.html');
    assert.equal(url.searchParams.get('from'), 'hub');
    assert.equal(url.searchParams.get('next'), 'studio.html?lang=ar');
  }
});
test('rejects untrusted destinations and preserves supported languages', () => {
  for (const url of ['https://evil.example/studio.html','http://auramenu.space/studio.html','https://auramenu.space/builder.html','https://evil@auramenu.space/studio.html','https://auramenu.space:8443/studio.html']) assert.throws(() => studioSignIn(url,'en'));
  assert.equal(new URL(studioSignIn('https://auramenu.space/studio.html','fr')).searchParams.get('lang'),'en');
});
