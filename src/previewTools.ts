import { execFileSync, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as https from 'https';
import * as os from 'os';
import * as path from 'path';

export const PreviewDistribution = '3142898f35a52c46cb2ad45b85f535f70a09f983';
const PreviewBuild = '1c755f81d6b8c264cf0c1f3a9f6dfc4294320534';
const PreviewManifestSha256 = '363b931331ae110df3670b8ec22981328ac01c40f2e314a2144935b92ddf0c27';
const PreviewOrigin = 'https://raw.githubusercontent.com';
const PreviewSource = `${PreviewOrigin}/qualiu/msr/${PreviewDistribution}/tools/`;
const ManifestName = 'SHA256SUMS';
const ToolNames = ['msr', 'nin'] as const;
type ToolName = typeof ToolNames[number];
type ReadAsset = (asset: string, byteLimit: number) => Promise<Buffer>;
export type PreviewTools = { readonly [name in ToolName]: string };

const installations = new Map<string, Promise<PreviewTools>>();
let activePreviewTools: PreviewTools | undefined;

export function getActivePreviewTools(): PreviewTools | undefined {
  return activePreviewTools;
}

export async function activatePreviewTools(storagePath: string): Promise<void> {
  activePreviewTools = await preparePreviewTools(storagePath);
}

export function quotePosixArgument(value: string): string {
  return "'" + value.replace(/'/g, "'\"'\"'") + "'";
}

export function getPreviewAssetSuffix(platform: string, arch: string): string | undefined {
  const suffix = arch === 'ia32' ? 'x86' : arch;
  if (platform === 'win32' && /^(arm64|x64|x86)$/.test(suffix)) {
    return `-${suffix}.exe`;
  }
  if (platform === 'linux' && /^(arm64|x64|x86)$/.test(suffix)) {
    return `-${suffix}.linux`;
  }
  if ((platform === 'darwin' && arch === 'arm64') || (platform === 'freebsd' && arch === 'x64')) {
    return `-${arch}.${platform}`;
  }
  return undefined;
}

export function isPreviewPlatformEnabled(platform = process.platform, arch = process.arch): boolean {
  return platform === 'darwin' && arch === 'arm64';
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function parsePreviewManifest(text: string): ReadonlyMap<string, string> {
  const checksums = new Map<string, string>();
  for (const line of text.trim().split(/\r?\n/)) {
    const entry = /^([0-9a-f]{64}) [ *]([\w.-]+)$/.exec(line);
    if (!entry || checksums.has(entry[2])) {
      throw new Error('Malformed or duplicate SHA-256 manifest entry');
    }
    checksums.set(entry[2], entry[1]);
  }
  return checksums;
}

function verifyManifest(bytes: Buffer, suffix: string): ReadonlyMap<string, string> {
  if (sha256(bytes) !== PreviewManifestSha256) {
    throw new Error('Preview checksum manifest does not match the pinned SHA-256');
  }
  const checksums = parsePreviewManifest(bytes.toString('utf8'));
  for (const name of ToolNames) {
    if (!checksums.has(name + suffix)) {
      throw new Error(`Preview checksum missing for ${name}${suffix}`);
    }
  }
  return checksums;
}

function fetchPreviewAsset(asset: string, byteLimit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let activeRequest: ReturnType<typeof https.get>;
    const timeout = setTimeout(() => {
      const error = new Error(`Timed out downloading preview ${asset}`);
      activeRequest.destroy(error);
      reject(error);
    }, 12000);
    const fail = (error: Error) => {
      clearTimeout(timeout);
      reject(error);
    };
    const request = (url: URL, redirects: number) => {
      activeRequest = https.get(url, response => {
        const status = response.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location && redirects < 3) {
          response.resume();
          try {
            const target = new URL(response.headers.location, url);
            if (target.origin !== PreviewOrigin || target.username || target.password) {
              throw new Error(`Unexpected preview download redirect for ${asset}`);
            }
            request(target, redirects + 1);
          } catch (error) {
            fail(error instanceof Error ? error : new Error(String(error)));
          }
          return;
        }
        if (status !== 200 || Number(response.headers['content-length']) > byteLimit) {
          response.destroy();
          fail(new Error(`Preview download rejected for ${asset} (HTTP ${status} or size limit)`));
          return;
        }
        let length = 0;
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => {
          length += chunk.length;
          if (length > byteLimit) {
            response.destroy(new Error(`Preview download exceeded size limit for ${asset}`));
          } else {
            chunks.push(chunk);
          }
        });
        response.once('aborted', () => fail(new Error(`Incomplete preview download for ${asset}`)));
        response.once('error', fail);
        response.once('end', () => {
          clearTimeout(timeout);
          resolve(Buffer.concat(chunks, length));
        });
      });
      activeRequest.once('error', fail);
    };
    request(new URL(PreviewSource + asset), 0);
  });
}

function readRegularFile(file: string, sizeLimit: number): Buffer {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > sizeLimit) {
    throw new Error('Invalid cached preview file');
  }
  return fs.readFileSync(file);
}

function removeTemporaryDirectory(directory: string): void {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      removeTemporaryDirectory(entryPath);
    } else {
      fs.unlinkSync(entryPath);
    }
  }
  fs.rmdirSync(directory);
}

function probeTools(pair: PreviewTools, cwd: string): void {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_') && key !== 'GIT_CONFIG_NOSYSTEM' && key !== 'GIT_CONFIG_GLOBAL') {
      delete (env as NodeJS.ProcessEnv)[key];
    }
  }
  const options = { cwd, env, encoding: 'utf8' as const, timeout: 5000, maxBuffer: 128 * 1024 };
  for (const tool of ToolNames) {
    const version = execFileSync(pair[tool], ['--version'], options);
    if (!version.startsWith(`${tool} `) || !version.includes('\nplatform: aarch64-apple-darwin') ||
      !version.includes(`\ncommit: ${PreviewBuild}`)) {
      throw new Error(`Unexpected preview build identity for ${tool}`);
    }
  }
  execFileSync('git', ['init', '-q', '--template='], options);
  fs.writeFileSync(path.join(cwd, 'tracked file.txt'), 'preview-needle\n');
  fs.writeFileSync(path.join(cwd, 'untracked.txt'), 'preview-needle\n');
  execFileSync('git', ['add', '--', 'tracked file.txt'], options);
  const msr = spawnSync(pair.msr, ['--ignore-env=all', '--repos', '.', '--git-ls-args', '--no-others',
    '-x', 'preview-needle', '--output-format', 'jsonl', '-C'], options);
  const nin = spawnSync(pair.nin, ['--ignore-env=all', '--first', 'stdin', '--latter', 'nul', '-u',
    '--output-format', 'jsonl', '-C'], { ...options, input: 'preview\npreview\nother\n' });
  for (const [result, schema, rows] of [[msr, 'msr.search.v1', 1], [nin, 'nin.set.v1', 2]] as const) {
    if (result.error || result.signal || result.status !== rows || result.stderr.trim()) {
      throw new Error(`Preview capability probe failed for ${schema}`);
    }
    const events = result.stdout.trim().split('\n').map(line => JSON.parse(line));
    const summary = events[events.length - 1];
    if (events[0].schema !== schema || summary.type !== 'summary' || summary.resultRows !== rows ||
      summary.scanComplete !== true || summary.hadErrors !== false ||
      (schema === 'msr.search.v1' && !events.some(event => event.type === 'file' && event.path === 'tracked file.txt'))) {
      throw new Error(`Unexpected preview capability output for ${schema}`);
    }
  }
}

const ManifestLimit = 64 * 1024;
const BinaryLimit = 16 * 1024 * 1024;

function verifyDirectory(directory: string, suffix: string): PreviewTools {
  if (!fs.lstatSync(directory).isDirectory()) {
    throw new Error('Invalid cached preview directory');
  }
  const pair = { msr: path.join(directory, 'msr'), nin: path.join(directory, 'nin') };
  const checksums = verifyManifest(readRegularFile(path.join(directory, ManifestName), ManifestLimit), suffix);
  for (const name of ToolNames) {
    if (sha256(readRegularFile(pair[name], BinaryLimit)) !== checksums.get(name + suffix)) {
      throw new Error(`Preview SHA-256 mismatch for ${name}${suffix}`);
    }
  }
  const probeDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-msr-probe-'));
  try {
    probeTools(pair, probeDirectory);
  } finally {
    removeTemporaryDirectory(probeDirectory);
  }
  return pair;
}

async function installPreview(root: string, destination: string, suffix: string, readAsset: ReadAsset): Promise<PreviewTools> {
  if (fs.existsSync(destination)) {
    return verifyDirectory(destination, suffix);
  }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const staging = fs.mkdtempSync(path.join(root, '.staging-'));
  let published = false;
  try {
    const manifest = await readAsset(ManifestName, ManifestLimit);
    const checksums = verifyManifest(manifest, suffix);
    fs.writeFileSync(path.join(staging, ManifestName), manifest, { mode: 0o600 });
    await Promise.all(ToolNames.map(name => readAsset(name + suffix, BinaryLimit))).then(assets => {
      assets.forEach((bytes, index) => {
        const name = ToolNames[index];
        if (sha256(bytes) !== checksums.get(name + suffix)) {
          throw new Error(`Preview SHA-256 mismatch for ${name}${suffix}`);
        }
        fs.writeFileSync(path.join(staging, name), bytes, { mode: 0o700 });
      });
    });
    verifyDirectory(staging, suffix);
    try {
      fs.renameSync(staging, destination);
      published = true;
    } catch (error) {
      if (!fs.existsSync(destination)) {
        throw error;
      }
      return verifyDirectory(destination, suffix);
    }
    return { msr: path.join(destination, 'msr'), nin: path.join(destination, 'nin') };
  } finally {
    if (!published) {
      removeTemporaryDirectory(staging);
    }
  }
}

export async function preparePreviewTools(storagePath: string, readAsset: ReadAsset = fetchPreviewAsset): Promise<PreviewTools> {
  const suffix = getPreviewAssetSuffix(process.platform, process.arch);
  if (!suffix || !isPreviewPlatformEnabled()) {
    throw new Error(`Preview is not enabled for ${process.platform}/${process.arch}`);
  }
  const root = path.join(storagePath, 'tool-preview');
  const destination = path.join(root, PreviewDistribution);
  let pending = installations.get(destination);
  if (!pending) {
    pending = installPreview(root, destination, suffix, readAsset).finally(() => installations.delete(destination));
    installations.set(destination, pending);
  }
  return pending;
}
