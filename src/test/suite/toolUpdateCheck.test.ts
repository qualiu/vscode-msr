import * as assert from 'assert';
import { EventEmitter } from 'events';
import type * as https from 'https';
import { PassThrough } from 'stream';
import { checkToolUpdates, isWeeklyCheckTime, readToolUpdateManifest } from '../../toolUpdateCheck';

const msr = { name: 'msr-arm64.darwin', md5: '11'.repeat(16) };
const nin = { name: 'nin-arm64.darwin', md5: 'ab'.repeat(16) };
const newDigest = '22'.repeat(16);
const sources = ['https://primary.test/md5.txt', 'https://mirror.test/md5.txt'];
const due = new Date(2026, 11, 1, 7);
const notDue = new Date(2026, 10, 30, 7);
const makeManifest = (msrDigest: string, ninDigest: string) =>
    `${ninDigest}\t${nin.name}\r\n${newDigest}  nin.exe\r\n${msrDigest}  ${msr.name}\r\n`;

function manifestRequest(statusCode: number, chunks: string[], abort = false): typeof https.get {
    return ((_url: string, callback: (response: PassThrough) => void) => {
        const request = Object.assign(new EventEmitter(), { setTimeout: () => undefined });
        queueMicrotask(() => {
            const response = Object.assign(new PassThrough(), { statusCode });
            callback(response);
            chunks.forEach(chunk => response.write(chunk));
            if (abort) {
                response.emit('aborted');
                response.destroy();
            } else {
                response.end();
            }
        });
        return request;
    }) as unknown as typeof https.get;
}

suite('Stable msr/nin update check (offline)', () => {
    test('Checks Tuesday from 07:00 through 12:59 in the host local time', () => {
        for (const [day, hour, minute, expected] of [
            [30, 7, 0, false], [1, 6, 59, false], [1, 7, 0, true], [1, 12, 59, true], [1, 13, 0, false],
        ] as const) {
            const now = new Date(2026, day === 30 ? 10 : 11, day, hour, minute);
            assert.strictEqual(isWeeklyCheckTime(2, 7, 12, now), expected, now.toString());
        }
    });

    test('Does not discover tools or fetch a manifest outside the weekly window', async () => {
        const result = await checkToolUpdates({
            sources, firstSource: 0, now: notDue,
            getInstalledTools: () => assert.fail('Unexpected tool lookup'),
            readManifest: async () => assert.fail('Unexpected request'),
        });
        assert.strictEqual(result, undefined);
    });

    for (const [label, msrDigest, ninDigest, expected] of [
        ['both current', msr.md5, nin.md5.toUpperCase(), []],
        ['only msr differs', newDigest, nin.md5, [msr.name]],
        ['only nin differs', msr.md5, newDigest, [nin.name]],
        ['both differ', newDigest, newDigest, [msr.name, nin.name]],
    ] as const) {
        test(`Compares the installed platform pair once: ${label}`, async () => {
            const calls: string[] = [];
            const manifest = makeManifest(msrDigest, ninDigest);
            const request = manifestRequest(200, [manifest.slice(0, 7), manifest.slice(7, 56), manifest.slice(56)]);
            const result = await checkToolUpdates({
                sources, firstSource: 0, now: due, getInstalledTools: () => [msr, nin],
                readManifest: url => {
                    calls.push(url);
                    return readToolUpdateManifest(url, request);
                },
            });
            assert.deepStrictEqual(calls, sources.slice(0, 1));
            assert.strictEqual(result?.tools.length, 2);
            assert.deepStrictEqual(result?.tools.filter(tool => tool.outdated).map(tool => tool.name), expected);
        });
    }

    test('Allows the existing debug override and patched Windows digest', async () => {
        const name = 'msr.exe';
        const result = await checkToolUpdates({
            sources, firstSource: 0, now: notDue, force: true,
            getInstalledTools: () => [{ ...msr, name, equivalentMd5: new Set([msr.md5]) }],
            readManifest: async () => `${newDigest}  ${name}\n`,
        });
        assert.deepStrictEqual(result?.tools, [{ name, current: msr.md5, latest: newDigest, outdated: false }]);
    });

    test('Retries an incomplete pair with the next mirror and keeps its actual index', async () => {
        const errors: string[] = [];
        const result = await checkToolUpdates({
            sources, firstSource: 1, now: due, getInstalledTools: () => [msr, nin],
            readManifest: async url => url === sources[1] ? `${msr.md5}  ${msr.name}\n` : makeManifest(msr.md5, nin.md5),
            onSourceError: (url, error) => errors.push(`${url}: ${String(error)}`),
        });
        assert.deepStrictEqual(errors, [`${sources[1]}: Error: Missing MD5 for ${nin.name}`]);
        assert.strictEqual(result?.index, 0);
        assert.strictEqual(result?.source, sources[0]);
    });

    test('Exhausts each failed source once without reporting updates', async () => {
        const calls: string[] = [];
        const errors: string[] = [];
        const result = await checkToolUpdates({
            sources, firstSource: 0, now: due, getInstalledTools: () => [msr, nin],
            readManifest: url => {
                calls.push(url);
                const first = url === sources[0];
                return readToolUpdateManifest(url, manifestRequest(first ? 503 : 200, [makeManifest(newDigest, newDigest)], !first));
            },
            onSourceError: (_url, error) => errors.push(String(error)),
        });
        assert.deepStrictEqual(calls, sources);
        assert.deepStrictEqual(errors, ['Error: HTTP 503', 'Error: Tool update manifest response aborted']);
        assert.strictEqual(result, undefined);
    });
});
