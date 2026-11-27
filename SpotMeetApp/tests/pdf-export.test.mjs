import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

// Loads utils/pdfExport with the print, sharing and file modules simulated, recording what each one receives.
function loadExport({ sharing = true, os = 'android' } = {}) {
  const calls = [];
  class File {
    constructor(...parts) { this.uri = parts.map(part => (typeof part === 'string' ? part : part.uri)).join('/'); }
    async move(target, options) { calls.push(['move', this.uri, target.uri, options]); this.uri = target.uri; }
  }
  const module = loadModule('../src/utils/pdfExport.ts', {
    'react-native': { Platform: { OS: os } },
    'expo-print': { async printToFileAsync(options) { calls.push(['print', options]); return { uri: 'file:///cache/Print/abc123.pdf', numberOfPages: 1 }; } },
    'expo-sharing': { async isAvailableAsync() { return sharing; }, async shareAsync(uri, options) { calls.push(['share', uri, options]); } },
    'expo-file-system': { File, Paths: { cache: { uri: 'file:///cache' } } },
  });
  return { ...module, calls };
}

test('the PDF is printed on A4, renamed with the name the person sees and opened in the share sheet', async () => {
  const { sharePdf, calls } = loadExport();
  assert.equal(await sharePdf('<p>Oi</p>', 'Manual do SpotMeet.pdf'), true);
  const plain = JSON.parse(JSON.stringify(calls));
  assert.deepEqual(plain[0], ['print', { html: '<p>Oi</p>', width: 595, height: 842 }]);
  assert.deepEqual(plain[1], ['move', 'file:///cache/Print/abc123.pdf', 'file:///cache/Manual do SpotMeet.pdf', { overwrite: true }]);
  assert.deepEqual(plain[2], ['share', 'file:///cache/Manual do SpotMeet.pdf', { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Manual do SpotMeet.pdf' }]);
});

test('without an app to receive the file, nothing is printed and the caller is told', async () => {
  const { sharePdf, calls } = loadExport({ sharing: false });
  assert.equal(await sharePdf('<p>Oi</p>', 'a.pdf'), false);
  assert.equal(calls.length, 0);
});

test('the file name keeps accents and loses the characters the file system refuses', () => {
  const { pdfFileName } = loadExport();
  assert.equal(pdfFileName('Votações - Reunião 1/2: "final"?'), 'Votações - Reunião 1_2_ _final__.pdf');
  assert.equal(pdfFileName('   '), 'SpotMeet.pdf');
});

// Renders the real PdfButton with simulated hooks and returns its button, its error line and how to tap it.
function renderButton(result) {
  const state = [], shared = [];
  let cursor = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    },
    useRef(value) { return react.useState({ current: value })[0]; },
  };
  const component = loadModule('../src/components/ui/PdfButton.tsx', {
    react, 'react-native': { Text: 'Text', View: 'View' },
    '../forms/FormButton': { __esModule: true, default: 'FormButton' },
    '../meetings/meetingStyles': { useMeetingStyles: () => ({ styles: {} }) },
    '../../utils/pdfExport': { async sharePdf(html, fileName) { shared.push([html, fileName]); if (result instanceof Error) throw result; return result; } },
  }).default;
  let built = 0;
  const render = () => {
    cursor = 0;
    const tree = component({ label: 'Baixar Manual em PDF', fileName: 'Manual do SpotMeet.pdf', html: () => { built++; return '<p>Manual</p>'; } });
    const children = [tree.props.children].flat(Infinity).filter(Boolean);
    const button = children.find(node => node.type === 'FormButton');
    const error = children.find(node => node.type === 'Text');
    return { button: button.props, error: error ? [error.props.children].flat().join('') : '' };
  };
  return { render, shared, built: () => built };
}

test('the button builds the page only when tapped and shows why the PDF did not open', async () => {
  const ok = renderButton(true);
  assert.equal(ok.built(), 0);
  await ok.render().button.onPress();
  assert.deepEqual(ok.shared, [['<p>Manual</p>', 'Manual do SpotMeet.pdf']]);
  assert.equal(ok.render().error, '');
  assert.equal(ok.render().button.loading, false);

  const none = renderButton(false);
  await none.render().button.onPress();
  assert.equal(none.render().error, 'Não foi possível abrir a janela para salvar ou enviar o PDF.');

  const failed = renderButton(new Error('print failed'));
  await failed.render().button.onPress();
  assert.equal(failed.render().error, 'Não foi possível gerar o PDF. Tente novamente.');
  assert.equal(failed.render().button.loading, false);
});
