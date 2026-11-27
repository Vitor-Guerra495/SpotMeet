import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/utils/validators.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const validators = {};
runInNewContext(compiled, { exports: validators });

const cases = JSON.parse(readFileSync(
  new URL('../../backend/src/test/resources/email-validation-cases.json', import.meta.url),
  'utf8',
));

for (const emailCase of cases) {
  test(emailCase.label, () => {
    assert.equal(validators.normalizeEmail(emailCase.input), emailCase.normalized);
    assert.equal(validators.isValidEmail(emailCase.input), emailCase.valid);
    assert.equal(validators.isValidEmail(emailCase.normalized), emailCase.valid);
  });
}

test('uses the same expression as the backend', () => {
  const javaSource = readFileSync(new URL(
    '../../backend/src/main/java/com/spotmeet/backend/dto/ValidationPatterns.java',
    import.meta.url,
  ), 'utf8');
  const match = javaSource.match(/EMAIL\s*=\s*(".*");/);
  assert.ok(match);
  assert.equal(validators.EMAIL_REGEX.source, JSON.parse(match[1]));
});
