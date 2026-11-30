import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getPreviewAssetSuffix, isPreviewPlatformEnabled, parsePreviewManifest, preparePreviewTools } from '../../previewTools';

suite('Pinned preview tools', () => {
  test('maps asset names without opting unverified hosts into the preview', () => {
    assert.strictEqual(getPreviewAssetSuffix('win32', 'ia32'), '-x86.exe');
    assert.strictEqual(getPreviewAssetSuffix('linux', 'arm64'), '-arm64.linux');
    assert.strictEqual(getPreviewAssetSuffix('darwin', 'arm64'), '-arm64.darwin');
    assert.strictEqual(getPreviewAssetSuffix('darwin', 'x64'), undefined);
    assert.strictEqual(isPreviewPlatformEnabled('win32', 'x64'), false);
  });

  test('parses exact manifest names and rejects invalid or duplicate rows', () => {
    const checksum = 'a'.repeat(64);
    const row = `${checksum}  msr-arm64.darwin`;
    assert.strictEqual(parsePreviewManifest(`${row}\r\n`).get('msr-arm64.darwin'), checksum);
    assert.throws(() => parsePreviewManifest(`${row}\n${row}`), /duplicate/);
    assert.throws(() => parsePreviewManifest(`${checksum}  ../msr`), /Malformed/);
  });

  test('an untrusted manifest never requests binaries or leaves a partial install', async function () {
    if (!isPreviewPlatformEnabled()) {
      this.skip();
    }
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-msr-preview-test-'));
    const assets: string[] = [];
    try {
      await assert.rejects(preparePreviewTools(directory, async asset => {
        assets.push(asset);
        return Buffer.from('not the pinned manifest');
      }), /does not match the pinned SHA-256/);
      assert.deepStrictEqual(assets, ['SHA256SUMS']);
      assert.deepStrictEqual(fs.readdirSync(path.join(directory, 'tool-preview')), []);
    } finally {
      fs.rmdirSync(path.join(directory, 'tool-preview'));
      fs.rmdirSync(directory);
    }
  });
});
