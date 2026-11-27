import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const source = new URL('../src/', import.meta.url);

function files(folder) {
  return readdirSync(folder).flatMap(name => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

test('copies and moves of expo-file-system are awaited, because they are asynchronous since SDK 56', () => {
  const loose = [];
  for (const path of files(source.pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
    const text = readFileSync(path, 'utf8');
    if (!text.includes("from 'expo-file-system'")) continue;
    text.split(/\r?\n/).forEach((line, index) => {
      if (/\.(copy|move)\(/.test(line) && !/\bawait\b/.test(line)) loose.push(`${path}:${index + 1}`);
    });
  }
  assert.deepEqual(loose, []);
});
