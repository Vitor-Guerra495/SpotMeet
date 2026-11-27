import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';
import { deferred } from './helpers/live-sync-harness.mjs';
import { createAppUpdateHarness, releaseResponse } from './helpers/app-update-harness.mjs';

const utility = loadModule('../src/utils/appUpdate.ts');
const installed = { applicationId: 'com.anonymous.SpotMeetApp', version: '1.0.0', versionCode: 1 };
const page = 'https://expo.dev/accounts/qa-team/projects/SpotMeetApp/builds/11111111-2222-3333-4444-555555555555';
const release = { ...installed, version: '1.1.0', versionCode: 2, downloadUrl: page };
const native = { platform: 'android', development: false, environment: 'standalone', applicationId: installed.applicationId, version: '1.0.0', build: '1' };
const configured = options => createAppUpdateHarness({ fetch: async () => releaseResponse(release), ...options });

test('reads the native package version and build without substituting JS manifest data', () => {
  assert.equal(utility.installedAndroidApp(native).versionCode, 1);
  assert.equal(utility.installedAndroidApp({ ...native, build: '2147483647' }).versionCode, 2147483647);
});

for (const [name, change] of Object.entries({
  iOS: { platform: 'ios' }, web: { platform: 'web' }, development: { development: true },
  ExpoGo: { environment: 'storeClient' }, wrongPackage: { applicationId: 'host.exp.exponent' },
  missingNativeVersion: { version: null }, missingNativeBuild: { build: null }, invalidVersion: { version: 'v1.0.0' },
  invalidBuild: { build: '0' }, oversizedBuild: { build: '2147483648' }, newline: { build: '1\n' },
})) test(`does not infer an installed APK for ${name}`, () => assert.equal(utility.installedAndroidApp({ ...native, ...change }), null));

for (const [name, changes] of Object.entries({
  equalBuild: { versionCode: 1 }, olderBuild: { versionCode: 0 }, olderName: { version: '0.9.9' },
  stringBuild: { versionCode: '2' }, floatBuild: { versionCode: 2.1 }, oversizedBuild: { versionCode: 2147483648 },
  otherPackage: { applicationId: 'other.app' }, invalidName: { version: '1.1' }, prerelease: { version: '1.1.0-beta' },
  newline: { version: '1.1.0\n' }, unicodeLine: { version: '1.1.0\u2028' },
})) test(`ignores inconsistent release metadata: ${name}`, () => assert.equal(utility.availableAndroidUpdate({ ...release, ...changes }, installed), null));

for (const url of ['http://expo.dev/', 'https://expo.dev.evil.test/', 'https://expo.dev@evil.test/',
  'file:///private/photo', 'javascript:alert(1)', 'intent://test', page + '?redirect=https://evil.test',
  page + '#fragment', page + '\n', page + '\u2028', page.replace('SpotMeetApp', 'OtherApp'), page.replace('/builds/', '/builds/../')]) {
  test(`rejects an untrusted download target: ${url.replace(/[\n\u2028]/g, '<newline>')}`, () => {
    assert.equal(utility.isExpoBuildPage(url), false);
    assert.equal(utility.availableAndroidUpdate({ ...release, downloadUrl: url }, installed), null);
  });
}

test('compares numeric version components and accepts a higher build with the same version name', () => {
  assert.ok(utility.availableAndroidUpdate({ ...release, version: '1.10.0' }, { ...installed, version: '1.9.0' }));
  assert.ok(utility.availableAndroidUpdate({ ...release, version: '1.0.0' }, installed));
  assert.ok(utility.availableAndroidUpdate({ ...release, downloadUrl: page + '/' }, installed));
  const parsed = utility.availableAndroidUpdate({ ...release, token: 'untrusted-extra-field', mandatory: true }, installed);
  assert.deepEqual(Object.keys(parsed).sort(), ['applicationId', 'downloadUrl', 'version', 'versionCode']);
});

test('checks in the background without account credentials and offers optional actions', async () => {
  const h = configured(); await h.flush();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, h.api.API_BASE_URL + '/app/android-release');
  assert.equal(h.requests[0].config.credentials, 'omit');
  assert.equal(h.requests[0].config.headers.Authorization, undefined);
  assert.equal(h.requests[0].config.body, undefined);
  assert.equal(h.requests[0].config.redirect, 'error');
  assert.match(h.text(), /1.1.0/); assert.match(h.text(), /continuar usando/);
  assert.equal(h.modals().length, 1);
  h.button('Atualizar'); h.button('Agora não');
  await h.press('Agora não'); assert.equal(h.modals().length, 0);
  h.setVisibility('background'); h.setVisibility('active'); await h.flush();
  assert.equal(h.requests.length, 1); assert.equal(h.modals().length, 0); h.unmount();
});

test('Android back dismisses the optional notice', async () => {
  const h = configured(); await h.flush(); h.modals()[0].onRequestClose();
  assert.equal(h.modals().length, 0); assert.equal(h.links.length, 0); h.unmount();
});

test('a captured update action cannot reopen a dismissed notice', async () => {
  const h = configured(); await h.flush(); const action = h.value.openUpdate;
  await h.press('Agora não'); await action(); assert.equal(h.links.length, 0); h.unmount();
});

for (const [name, options] of Object.entries({ iOS: { platform: 'ios' }, development: { development: true },
  ExpoGo: { environment: 'storeClient' }, wrongPackage: { application: { applicationId: 'host.exp.exponent' } } })) {
  test(`does not contact the release endpoint in ${name}`, async () => {
    const h = configured(options); await h.flush(); assert.equal(h.requests.length, 0); assert.equal(h.modals().length, 0); h.unmount();
  });
}

for (const [name, fetch] of Object.entries({
  offline: async () => { throw Error('private server detail'); },
  unavailable: async () => releaseResponse(release, 503), missingEndpoint: async () => releaseResponse(null, 404),
  disabled: async () => releaseResponse(null, 204), equal: async () => releaseResponse(installed),
  malformedJson: async () => releaseResponse('{bad'), html: async () => releaseResponse(release, 200, 'text/html'),
  jsonp: async () => releaseResponse(release, 200, 'application/jsonp'),
  oversizedHeader: async () => releaseResponse(release, 200, 'application/json', '4097'),
  oversizedBody: async () => releaseResponse(' '.repeat(4097)),
  untrustedLink: async () => releaseResponse({ ...release, downloadUrl: 'javascript:alert(1)' }),
})) test(`does not block access or show an error for version-check failure: ${name}`, async () => {
  const h = configured({ fetch }); await h.flush(); assert.equal(h.modals().length, 0); assert.equal(h.value.error, '');
  assert.equal(h.links.length, 0); assert.equal(h.timerCount(), 0); h.unmount();
});

test('aborts a timed out request and ignores its late response until a new app opening', async () => {
  const pending = deferred(), h = configured({ fetch: () => pending.promise });
  await h.advance(6000); assert.equal(h.requests[0].config.signal.aborted, true);
  pending.resolve(releaseResponse(release)); await h.flush(); assert.equal(h.modals().length, 0);
  h.setVisibility('background'); h.setVisibility('active'); await h.flush(); assert.equal(h.requests.length, 1); h.unmount();
  const reopened = configured(); await reopened.flush(); assert.equal(reopened.modals().length, 1); reopened.unmount();
});

test('does not show a late request after backgrounding or unmounting', async () => {
  const pending = deferred(), h = configured({ fetch: () => pending.promise });
  h.setVisibility('background'); assert.equal(h.requests[0].config.signal.aborted, true);
  h.unmount(); pending.resolve(releaseResponse(release)); await h.flush();
  assert.equal(h.writesAfterUnmount(), 0); assert.equal(h.timerCount(), 0); assert.equal(h.listenerCount(), 0);
});

test('starts only after the app becomes active when mounted in the background', async () => {
  const h = configured({ initialVisibility: 'background' }); await h.flush(); assert.equal(h.requests.length, 0);
  h.setVisibility('active'); await h.flush(); assert.equal(h.modals().length, 1); h.unmount();
});

for (const state of ['locked', 'covered', 'offered', 'busy']) test(`preserves biometric protection when ${state}`, async () => {
  const h = configured(); h.setBiometric({ [state]: true }); await h.flush(); assert.equal(h.modals().length, 0);
  await h.value.openUpdate(); assert.equal(h.links.length, 0);
  h.setBiometric({ [state]: false }); assert.equal(h.modals().length, 1); h.unmount();
});

test('opens only the validated Expo page once without changing navigation or installing anything', async () => {
  const pending = deferred(), h = configured({ openURL: () => pending.promise }); await h.flush();
  const first = h.value.openUpdate(), second = h.value.openUpdate();
  assert.equal(h.links.length, 1); assert.equal(h.links[0], page); assert.equal(h.button('Atualizar').disabled, true);
  h.setVisibility('background'); assert.equal(h.modals().length, 0);
  pending.resolve(); await Promise.all([first, second]); await h.flush();
  h.setVisibility('active'); assert.equal(h.modals().length, 0); assert.equal(h.requests.length, 1); h.unmount();
});

test('a browser failure stays optional and can be retried without exposing native error details', async () => {
  const h = configured({ openURL: async () => { throw Error('private native detail'); } }); await h.flush();
  await h.press('Atualizar'); assert.match(h.text(), /Não foi possível abrir a página/); assert.doesNotMatch(h.text(), /private/);
  await h.press('Atualizar'); assert.equal(h.links.length, 2);
  await h.press('Agora não'); assert.equal(h.modals().length, 0); h.unmount();
});

test('a stalled browser operation releases its button and ignores late completion after dismissal', async () => {
  const pending = deferred(), h = configured({ openURL: () => pending.promise }); await h.flush();
  const opening = h.value.openUpdate(); await h.advance(6000); assert.equal(h.value.opening, false);
  await h.press('Agora não'); pending.resolve(); await opening; await h.flush();
  assert.equal(h.modals().length, 0); assert.equal(h.timerCount(), 0); h.unmount();
});

test('changing API discards an old offer and ignores the previous server response', async () => {
  const pending = deferred(); let count = 0;
  const h = configured({ fetch: () => ++count === 1 ? pending.promise : Promise.resolve(releaseResponse(null, 204)) });
  h.setApi('https://other.example.test/api'); pending.resolve(releaseResponse(release)); await h.flush();
  assert.equal(h.requests[0].config.signal.aborted, true); assert.equal(h.modals().length, 0); assert.equal(h.requests.length, 2); h.unmount();
});

test('a captured update action cannot open an offer from a previous API', async () => {
  const h = configured(); await h.flush(); const action = h.value.openUpdate;
  h.setApi('https://other.example.test/api'); await action(); assert.equal(h.links.length, 0); h.unmount();
});
