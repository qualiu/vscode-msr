import * as assert from 'assert';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PreviewMsrVariable, withGitSearchPreview } from '../../gitSearchPreview';
import { quotePosixArgument } from '../../previewTools';

const LegacyBody = 'msr -w "$MSR_REPO_PATHS_FILE" --no-check --xd "${@}" ; msrExit=$?; exit $msrExit';
const LegacyAlias = `alias gfind-file='function _gfind_file() {\n  ${LegacyBody.replace('msrExit=$?', 'local msrExit=$?').replace('exit $msrExit', 'return $msrExit')}\n}; _gfind_file'`;

suite('Git search preview', () => {
    test('Leaves complex generated searches unchanged', () => {
        for (const body of [
            LegacyAlias.replace(' --xd', ' -t "sample|another"'),
            LegacyAlias.replace(' ; local', ' | nin; local'),
            LegacyAlias.replace(' --xd', ' --custom-flag')
        ]) {
            assert.strictEqual(withGitSearchPreview(body, '/repo', '/tool/msr', false), body);
        }
    });

    test('Routes simple searches and preserves fallback, argv, cwd, and status in Bash and Zsh', function () {
        if (process.platform !== 'darwin') {
            this.skip();
        }
        const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'git-preview-test-'));
        try {
            const repo = path.join(fs.realpathSync(fixture), "示例 repo's root");
            const nested = path.join(repo, 'nested dir');
            const executable = path.join(repo, "tool's dir", 'msr');
            fs.mkdirSync(nested, { recursive: true });
            fs.mkdirSync(path.dirname(executable));
            execFileSync('git', ['init', '-q', repo]);
            fs.writeFileSync(executable, '#!/bin/sh\nprintf "preview:%s\\n" "$PWD"\nprintf "<%s>\\n" "$@"\nexit "${TEST_RESULT:-0}"\n', { mode: 0o700 });
            const alias = withGitSearchPreview(LegacyAlias, repo, executable, false);
            const script = path.join(fixture, 'gfind-file');
            fs.writeFileSync(script, withGitSearchPreview(LegacyBody, repo, executable, true));
            const run = (shell: string, args: string[], marker: boolean, gitArgs = '', result = '0', standalone = false) => {
                const launch = standalone ? `${shell} ${quotePosixArgument(script)} "$@"` : `eval 'gfind-file "$@"'`;
                const code = `
if [ -n "$BASH_VERSION" ]; then shopt -s expand_aliases; fi
msr() { printf 'legacy:<%s>\\n' "$@"; return 7; }
${standalone ? 'export -f msr' : alias}
${launch}
result=$?
printf 'cwd:%s\\n' "$PWD"
exit "$result"
`;
                return spawnSync(shell, ['-c', code, 'test', ...args], {
                    cwd: nested, encoding: 'utf8',
                    env: {
                        ...process.env, [PreviewMsrVariable]: marker ? executable : '', Git_List_Args: gitArgs, TEST_RESULT: result,
                        Skip_Junk_Name: '--np', Skip_Junk_Paths: '.*'
                    }
                });
            };
            for (const shell of ['/bin/bash', '/bin/zsh']) {
                for (const code of ['0', '1', '255']) {
                    const result = run(shell, ['-x', '示例 ; $HOME', '-f', 'foo|bar'], true, '', code);
                    assert.strictEqual(result.status, Number(code), result.stderr);
                    assert.ok(result.stdout.includes(`preview:${repo}\n`));
                    assert.ok(result.stdout.includes('<--git-ls-args>\n<--no-others>\n'));
                    assert.ok(result.stdout.includes('<--group-by>\n<file>\n'));
                    assert.ok(!result.stdout.includes('<-P>'));
                    assert.ok(!result.stdout.includes('<--np>'));
                    assert.ok(result.stdout.includes('<-x>\n<示例 ; $HOME>\n<-f>\n<foo|bar>\n'));
                    assert.ok(result.stdout.endsWith(`cwd:${nested}\n`));
                }
                const whitespaceOnly = run(shell, ['-x', 'sample'], true, ' \t ');
                assert.strictEqual(whitespaceOnly.status, 0, whitespaceOnly.stderr);
                assert.ok(whitespaceOnly.stdout.startsWith(`preview:${repo}\n`));
                const explicitPathSuppression = run(shell, ['-x', 'sample', '-P'], true);
                assert.strictEqual(explicitPathSuppression.status, 0, explicitPathSuppression.stderr);
                assert.ok(explicitPathSuppression.stdout.includes('<-x>\n<sample>\n<-P>\n'));
                for (const result of [run(shell, ['-l'], true), run(shell, ['-x', 'sample'], false), run(shell, ['-x', 'sample'], true, '--recurse-submodules')]) {
                    assert.strictEqual(result.status, 7, result.stderr);
                    assert.ok(result.stdout.startsWith('legacy:<-w>\n'));
                }
            }
            const standalone = run('/bin/bash', ['-x', 'sample'], true, '', '2', true);
            assert.strictEqual(standalone.status, 2, standalone.stderr);
            assert.ok(standalone.stdout.startsWith(`preview:${repo}\n`));
        } finally {
            fs.rmSync(fixture, { recursive: true, force: true });
        }
    });
});
