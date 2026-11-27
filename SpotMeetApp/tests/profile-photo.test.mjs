import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule } from './helpers/screen-harness.mjs';
import { createPhotoHarness, photoAccount, photoData, emptyPhoto, reply } from './helpers/profile-photo-harness.mjs';
import { deferred } from './helpers/live-sync-harness.mjs';

const data = loadModule('../src/utils/profilePhotoData.ts');
test('photo responses whitelist fields and bind images to the authenticated account', () => {
  const result = data.parseProfilePhoto({ ...photoData(), token: 'ignored', email: 'private' }, 1);
  assert.deepEqual(Object.keys(result), ['userId', 'imageBase64', 'version']);
  assert.equal(data.parseProfilePhoto(emptyPhoto(), 1).imageBase64, null);
});
test('the photo view exposes no token, API address or internal session scope', async () => {
  const h = createPhotoHarness({ fetch: () => reply(photoData()) }); await h.value().refresh();
  const value = h.value(); assert.equal('scope' in value, false); assert.equal('token' in value, false); assert.equal('api' in value, false); h.unmount();
});
for (const value of [null, [], {}, photoData(2), { ...photoData(), imageBase64: 'https://other.example.com/photo' },
  { ...photoData(), imageBase64: 'data:image/svg+xml;base64,AAAA' }, { ...photoData(), version: '../other' },
  { ...photoData(), imageBase64: '/9j/=' }, { ...photoData(), imageBase64: '/9j/<script>' },
  { ...photoData(), imageBase64: null }, { ...photoData(), imageBase64: '/9j/' + 'A'.repeat(1398104) }]) {
  test('malformed or foreign photo data is rejected', () => assert.throws(() => data.parseProfilePhoto(value, 1)));
}
test('no photo reads or native permissions run before a photo editor requests them', async () => {
  const h = createPhotoHarness(); await h.flush(); assert.equal(h.requests.length, 0); assert.equal(h.picks.length, 0); h.unmount();
});
test('loading the own photo uses the bearer and the fixed private endpoint', async () => {
  const h = createPhotoHarness({ fetch: () => reply(photoData()) }); await h.value().refresh(); await h.flush();
  assert.equal(h.requests[0].url, 'https://api.example.com/api/users/me/photo');
  assert.equal(h.requests[0].headers.Authorization, 'Bearer photo-test-session'); assert.equal(h.value().photo.version, photoData().version); h.unmount();
});
test('selection needs an explicit save and upload contains only the generated image part', async () => {
  const h = createPhotoHarness({ fetch: () => reply(photoData()) }); await h.value().select('library'); await h.flush();
  assert.equal(h.requests.length, 0); assert.ok(h.value().draft);
  await h.value().save(); await h.flush(); const request = h.requests[0];
  assert.equal(request.method, 'PUT'); assert.deepEqual(Object.keys(request.headers), ['Authorization']);
  assert.equal(request.body.fields.length, 1); assert.equal(request.body.fields[0].name, 'photo');
  // The part is an expo-file-system File for the draft, the only form part the Expo fetch uploads.
  assert.equal(request.body.fields[0].value.uri, 'file:///cache/draft.jpg');
  assert.equal(h.value().draft, null); assert.equal(h.alerts.length, 1); assert.equal(h.releases.length, 1); h.unmount();
});
test('cancelling a draft keeps the saved image without a backend write', async () => {
  const h = createPhotoHarness({ fetch: () => reply(photoData()) }); await h.value().refresh(); await h.value().select('camera');
  h.value().discard(); await h.flush(); assert.equal(h.value().draft, null); assert.ok(h.value().photo.imageBase64);
  assert.equal(h.requests.length, 1); assert.equal(h.releases.length, 1); h.unmount();
});
test('a cancelled native picker keeps the previous draft', async () => {
  let count = 0; const h = createPhotoHarness({ pick: () => ++count === 1 ? { uri: 'file:///cache/first.jpg' } : null });
  await h.value().select('library'); await h.value().select('camera'); assert.equal(h.value().draft.uri, 'file:///cache/first.jpg'); h.unmount();
});
test('replacing a draft releases only the previous temporary image', async () => {
  let count = 0; const h = createPhotoHarness({ pick: () => ({ uri: 'file:///cache/' + ++count + '.jpg' }) });
  await h.value().select('library'); await h.value().select('camera');
  assert.equal(h.value().draft.uri, 'file:///cache/2.jpg'); assert.deepEqual(h.releases, ['file:///cache/1.jpg']); h.unmount();
});
for (const status of [400, 413, 500, 503]) {
  test(`failed photo save (${status}) keeps the draft without success or internal details`, async () => {
    const h = createPhotoHarness({ fetch: () => reply({ message: 'private JDBC detail' }, status) }); await h.value().select('library'); await h.value().save();
    assert.ok(h.value().draft); assert.equal(h.alerts.length, 0); assert.doesNotMatch(h.value().error, /JDBC|private/); h.unmount();
  });
}
test('malformed success cannot clear a draft or display a saved toast', async () => {
  const h = createPhotoHarness({ fetch: () => reply(photoData(2)) }); await h.value().select('camera'); await h.value().save();
  assert.ok(h.value().draft); assert.equal(h.alerts.length, 0); h.unmount();
});
test('delete waits for 204 before replacing the image with the default avatar', async () => {
  const pending = deferred(); const h = createPhotoHarness({ fetch: request => request.method === 'DELETE' ? pending.promise : reply(photoData()) });
  await h.value().refresh(); const removing = h.value().remove(); await h.flush(); assert.ok(h.value().photo.imageBase64);
  pending.resolve(reply(null, 204)); await removing; await h.flush(); assert.equal(h.value().photo.imageBase64, null); assert.equal(h.alerts.length, 1); h.unmount();
});
test('failed or malformed delete never pretends the saved photo was removed', async () => {
  const h = createPhotoHarness({ fetch: request => reply(request.method === 'DELETE' ? {} : photoData()) }); await h.value().refresh(); await h.value().remove();
  assert.ok(h.value().photo.imageBase64); assert.equal(h.alerts.length, 0); h.unmount();
});
for (const key of ['locked', 'covered', 'offered']) {
  test(`photo reads, writes and native selection stop while biometric ${key}`, async () => {
    const h = createPhotoHarness({ biometric: { [key]: true } }); await h.value().refresh(); await h.value().select('camera'); await h.value().remove();
    assert.equal(h.requests.length, 0); assert.equal(h.picks.length, 0); h.unmount();
  });
}
test('native selection can finish behind the lock but saving waits for unlock and confirmation', async () => {
  const pending = deferred(); const h = createPhotoHarness({ pick: () => pending.promise, fetch: () => reply(photoData()) });
  const choosing = h.value().select('camera'); h.visibility('background'); h.biometric({ locked: true });
  pending.resolve({ uri: 'file:///cache/new.jpg' }); await choosing; await h.flush();
  assert.equal(h.value().draft, null); await h.value().save(); assert.equal(h.requests.length, 0);
  h.visibility('active'); h.biometric({ locked: false }); assert.equal(h.value().draft.uri, 'file:///cache/new.jpg');
  assert.equal(h.requests.length, 0); await h.value().save(); assert.equal(h.requests.length, 1); h.unmount();
});
for (const scenario of ['logout', 'same-token-new-session', 'account', 'server', 'lock', 'background', 'unmount']) {
  test(`late reads cannot expose a private photo after ${scenario}`, async () => {
    const pending = deferred(); const h = createPhotoHarness({ fetch: () => pending.promise }); const loading = h.value().refresh();
    if (scenario === 'logout') await h.logout();
    if (scenario === 'same-token-new-session') h.login();
    if (scenario === 'account') h.login({ ...photoAccount, token: 'another-session', userId: 2 });
    if (scenario === 'server') h.api.API_BASE_URL = 'https://other.example.com/api';
    if (scenario === 'lock') h.biometric({ locked: true });
    if (scenario === 'background') h.visibility('background');
    if (scenario === 'unmount') h.unmount();
    pending.resolve(reply(photoData())); await loading; await h.flush(); assert.equal(h.value().photo, null); assert.equal(h.alerts.length, 0); h.unmount();
  });
}
test('every render hides the old image when the authenticated account changes', async () => {
  const frames = []; const h = createPhotoHarness({ onRender: value => frames.push(value.photo), fetch: () => reply(photoData()) });
  await h.value().refresh(); frames.length = 0; h.login({ ...photoAccount, userId: 2, token: 'another-session' });
  assert.ok(frames.length); assert.ok(frames.every(photo => photo === null)); h.unmount();
});
test('starting a read against another API cannot temporarily publish the previous servers photo', async () => {
  const pending = deferred(); let count = 0;
  const h = createPhotoHarness({ fetch: () => ++count === 1 ? reply(photoData()) : pending.promise }); await h.value().refresh();
  h.api.API_BASE_URL = 'https://other.example.com/api'; const loading = h.value().refresh(); await h.flush(); assert.equal(h.value().photo, null);
  pending.resolve(reply(emptyPhoto())); await loading; h.unmount();
});
test('an old native result is discarded and cleaned after logout and another account login', async () => {
  const pending = deferred(); const h = createPhotoHarness({ pick: () => pending.promise }); const choosing = h.value().select('camera');
  await h.logout(); h.login({ ...photoAccount, token: 'another-session', userId: 2 });
  await h.value().refresh(); assert.equal(h.requests.length, 1);
  pending.resolve({ uri: 'file:///cache/old.jpg' }); await choosing; await h.flush();
  assert.equal(h.value().draft, null); assert.deepEqual(h.releases, ['file:///cache/old.jpg']); assert.equal(h.picks.length, 1); h.unmount();
});
test('rapid duplicate selection and saves do not create parallel native dialogs or uploads', async () => {
  const picking = deferred(), saving = deferred(); const h = createPhotoHarness({ pick: () => picking.promise, fetch: () => saving.promise });
  const first = h.value().select('camera'); await h.value().select('library'); assert.equal(h.picks.length, 1);
  picking.resolve({ uri: 'file:///cache/new.jpg' }); await first;
  const saved = h.value().save(); await h.value().save(); assert.equal(h.requests.length, 1);
  saving.resolve(reply(photoData())); await saved; h.unmount();
});
test('request timeout and cleanup abort reads and release timers and native listeners', async () => {
  const pending = deferred(); const h = createPhotoHarness({ fetch: () => pending.promise }); const reading = h.value().refresh();
  assert.equal(h.timerCount(), 1); h.timeout(); assert.equal(h.requests[0].signal.aborted, true);
  pending.resolve(reply(photoData())); await reading; await h.flush(); assert.equal(h.value().photo, null); assert.equal(h.timerCount(), 0);
  h.unmount(); assert.equal(h.listenerCount(), 0);
});
test('logout releases the selected temporary photo and never sends it to the next account', async () => {
  const h = createPhotoHarness(); await h.value().select('library'); await h.logout(); await h.value().save();
  assert.equal(h.value().draft, null); assert.equal(h.releases.length, 1); assert.equal(h.requests.length, 0); h.unmount();
});
test('returning from a native picker refreshes the stored photo after pending selection finishes', async () => {
  const pending = deferred(); const h = createPhotoHarness({ pick: () => pending.promise, fetch: () => reply(photoData()) });
  const choosing = h.value().select('camera'); h.visibility('background'); h.biometric({ locked: true });
  h.visibility('active'); h.biometric({ locked: false }); await h.value().refresh();
  assert.equal(h.requests.length, 0);
  pending.resolve({ uri: 'file:///cache/new.jpg' }); await choosing; await h.flush();
  assert.equal(h.requests.length, 1); assert.ok(h.value().photo.imageBase64); assert.ok(h.value().draft); h.unmount();
});
test('a read cancelled in background cannot prevent a fresh read requested on return', async () => {
  const pending = deferred(); let count = 0;
  const h = createPhotoHarness({ fetch: () => ++count === 1 ? pending.promise : reply(photoData()) });
  const loading = h.value().refresh(); h.visibility('background'); h.visibility('active'); await h.value().refresh();
  pending.resolve(reply(emptyPhoto())); await loading; await h.flush();
  assert.equal(h.requests.length, 2); assert.ok(h.value().photo.imageBase64); h.unmount();
});
