import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule } from './helpers/screen-harness.mjs';

function nativePicker(options = {}) {
  const permissions = [], launches = [], manipulations = [], deleted = [], released = [];
  const asset = { uri: 'file:///photos/original.jpg', width: 800, height: 600, fileSize: 100000, ...options.asset };
  const output = { uri: 'file:///cache/spotmeet/reduced.jpg', width: 512, height: 512, ...options.output };
  const image = { async saveAsync(settings) { manipulations.push(['save', settings]); if (options.saveError) throw new Error('native detail'); return output; }, release() { released.push('image'); } };
  const context = { crop(rect) { manipulations.push(['crop', rect]); }, resize(size) { manipulations.push(['resize', size]); },
    async renderAsync() { if (options.decodeError) throw new Error('native detail'); return image; }, release() { released.push('context'); } };
  class File {
    constructor(uri) { this.uri = uri; }
    get exists() { return !deleted.includes(this.uri); }
    get size() { return options.size ?? 100000; }
    delete() { deleted.push(this.uri); }
  }
  const launch = source => async settings => { launches.push({ source, settings }); return options.cancel ? { canceled: true } : { canceled: false, assets: [asset] }; };
  const utility = loadModule('../src/utils/profilePhotoPicker.ts', {
    'react-native': { Platform: { OS: options.platform ?? 'android' } },
    'expo-image-picker': { async requestCameraPermissionsAsync() { permissions.push('camera'); return { granted: options.permission ?? true }; },
      launchCameraAsync: launch('camera'), launchImageLibraryAsync: launch('library') },
    'expo-image-manipulator': { ImageManipulator: { manipulate(uri) { manipulations.push(['source', uri]); return context; } }, SaveFormat: { JPEG: 'jpeg' } },
    'expo-file-system': { File, Paths: { cache: { uri: 'file:///cache/spotmeet/' } } },
    './profilePhotoData': loadModule('../src/utils/profilePhotoData.ts'),
  }, { URL });
  return { utility, permissions, launches, manipulations, deleted, released, asset, output };
}

for (const platform of ['android', 'ios']) {
  test(`gallery on ${platform} selects one image, crops square and reduces without broad media permission`, async () => {
    const h = nativePicker({ platform }); const draft = await h.utility.pickProfilePhoto('library');
    assert.deepEqual(h.permissions, []); assert.equal(h.launches.length, 1);
    const settings = h.launches[0].settings; assert.deepEqual([...settings.mediaTypes], ['images']); assert.equal(settings.exif, false);
    assert.equal(settings.allowsEditing, true); assert.deepEqual([...settings.aspect], [1, 1]);
    const crop = h.manipulations.find(row => row[0] === 'crop')[1]; assert.deepEqual({ ...crop }, { originX: 100, originY: 0, width: 600, height: 600 });
    const resize = h.manipulations.find(row => row[0] === 'resize')[1]; assert.deepEqual({ ...resize }, { width: 512, height: 512 });
    assert.equal(h.manipulations.find(row => row[0] === 'save')[1].format, 'jpeg'); assert.deepEqual(h.released, ['image', 'context']);
    h.utility.releaseDraftPhoto(draft); h.utility.releaseDraftPhoto(draft);
    assert.deepEqual(h.deleted, ['file:///cache/spotmeet/reduced.jpg']);
  });
}
test('camera asks permission only when requested and never starts after refusal', async () => {
  const h = nativePicker({ permission: false }); await assert.rejects(h.utility.pickProfilePhoto('camera'), /Permita o acesso/);
  assert.deepEqual(h.permissions, ['camera']); assert.equal(h.launches.length, 0); assert.equal(h.manipulations.length, 0);
});
test('camera selection uses the image-only flow after permission', async () => {
  const h = nativePicker(); const draft = await h.utility.pickProfilePhoto('camera');
  assert.deepEqual(h.permissions, ['camera']); assert.equal(h.launches[0].source, 'camera'); h.utility.releaseDraftPhoto(draft);
});
test('cancelling native selection creates no file and does not change the profile', async () => {
  const h = nativePicker({ cancel: true }); assert.equal(await h.utility.pickProfilePhoto('library'), null);
  assert.equal(h.manipulations.length, 0); assert.equal(h.deleted.length, 0);
});
for (const asset of [{ width: 0 }, { width: NaN }, { width: Infinity }, { width: 8000, height: 8000 }, { fileSize: 20971521 },
  { uri: 'https://other.example.com/image.jpg' }, { uri: 'data:image/svg+xml;base64,AAAA' }]) {
  test('invalid, remote or oversized picker assets never reach native image processing', async () => {
    const h = nativePicker({ asset }); await assert.rejects(h.utility.pickProfilePhoto('library'));
    assert.equal(h.manipulations.length, 0); assert.equal(h.deleted.length, 0);
  });
}
for (const output of [{ uri: 'file:///documents/private.jpg' }, { uri: 'file:///cache/spotmeet/../private.jpg' }, { uri: 'https://other.example.com/image.jpg' }]) {
  test('unexpected output locations are never registered for deletion or uploaded', async () => {
    const h = nativePicker({ output }); await assert.rejects(h.utility.pickProfilePhoto('library'));
    assert.deepEqual(h.deleted, []); assert.deepEqual(h.released, ['image', 'context']);
  });
}
for (const options of [{ size: 1048577 }, { size: 0 }, { output: { width: 513, height: 513 } }, { output: { width: 512, height: 256 } }]) {
  test('an invalid prepared photo is rejected and its own temporary file is removed', async () => {
    const h = nativePicker(options); await assert.rejects(h.utility.pickProfilePhoto('library'));
    assert.deepEqual(h.deleted, ['file:///cache/spotmeet/reduced.jpg']); assert.deepEqual(h.released, ['image', 'context']);
  });
}
test('small images are not enlarged and source originals are never deleted', async () => {
  const h = nativePicker({ asset: { width: 32, height: 32 }, output: { width: 32, height: 32 } });
  const draft = await h.utility.pickProfilePhoto('library');
  assert.equal(h.manipulations.find(row => row[0] === 'resize')[1].width, 32);
  h.utility.releaseDraftPhoto({ uri: h.asset.uri }); assert.equal(h.deleted.length, 0);
  h.utility.releaseDraftPhoto(draft); assert.equal(h.deleted.includes(h.asset.uri), false);
});
test('native failures release decoding resources', async () => {
  for (const option of [{ decodeError: true }, { saveError: true }]) {
    const h = nativePicker(option); await assert.rejects(h.utility.pickProfilePhoto('library'));
    assert.ok(h.released.includes('context')); assert.equal(h.deleted.length, 0);
  }
});
test('the web path does not request native permissions or launch a picker', async () => {
  const h = nativePicker({ platform: 'web' }); await assert.rejects(h.utility.pickProfilePhoto('camera'), /Android ou iOS/);
  assert.equal(h.permissions.length, 0); assert.equal(h.launches.length, 0);
});
test('an invalidated session does not open the camera after the permission step', async () => {
  const h = nativePicker(); assert.equal(await h.utility.pickProfilePhoto('camera', () => false), null);
  assert.equal(h.permissions.length, 1); assert.equal(h.launches.length, 0);
});
test('a result from an invalidated session is not decoded', async () => {
  let calls = 0; const h = nativePicker(); assert.equal(await h.utility.pickProfilePhoto('library', () => ++calls === 1), null);
  assert.equal(h.launches.length, 1); assert.equal(h.manipulations.length, 0);
});
test('session invalidation during save removes only the newly created temporary file', async () => {
  let calls = 0; const h = nativePicker(); assert.equal(await h.utility.pickProfilePhoto('library', () => ++calls < 4), null);
  assert.deepEqual(h.deleted, ['file:///cache/spotmeet/reduced.jpg']); assert.deepEqual(h.released, ['image', 'context']);
});
