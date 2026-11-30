import * as assert from 'assert';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { addGitSearchPreviews, PreviewMsrVariable, withGitSearchPreview } from '../../gitSearchPreview';
import { quotePosixArgument } from '../../previewTools';

const LegacyBody = 'msr -w "$MSR_REPO_PATHS_FILE" --no-check --xd "${@}" ; msrExit=$?; exit $msrExit';
const LegacyAlias = `alias gfind-file='function _gfind_file() {\n  ${LegacyBody.replace('msrExit=$?', 'local msrExit=$?').replace('exit $msrExit', 'return $msrExit')}\n}; _gfind_file'`;
const fakeTools = { msr: '/tool/msr', nin: '/tool/nin' };

suite('Git search preview', () => {
    test('Leaves complex generated searches unchanged', () => {
        for (const body of [
            LegacyAlias.replace(' --xd', ' -t "sample|another"'),
            LegacyAlias.replace(' ; local', ' | nin; local'),
            LegacyAlias.replace(' --xd', ' --custom-flag')
        ]) {
            assert.strictEqual(withGitSearchPreview('gfind-file', body, '/repo', fakeTools, false), body);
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
            const reducer = path.join(path.dirname(executable), 'nin');
            fs.writeFileSync(reducer, '#!/bin/sh\ncat\nprintf "reducer:\\n"\nprintf "<%s>\\n" "$@"\nexit 3\n', { mode: 0o700 });
            const tools = { msr: executable, nin: reducer };
            function variant(name: string, command: string): string {
                return LegacyAlias.replace('alias gfind-file', `alias ${name}`).replace(/_gfind_file/g, '_' + name.replace(/-/g, '_'))
                    .replace('--xd "${@}"', () => command);
            }
            const plain = variant('sort-by-size', '--xd --sz --wt -l $*');
            const aliases = new Map([
                ['gfind-file', LegacyAlias],
                ['gfind-small', variant('gfind-small', '--xd --s1 1B --s2 1.6MB -I "${@}"')],
                ['gfind-top-type', variant('gfind-top-type', String.raw`-l -PAC --xd -k 18 | nin nul "\.(\w+)$" -p -d $*`)],
                ['gsort-code-by-size', variant('gsort-code-by-size', '-f "[.]ts$" --xd --sz --wt -l $*')],
                ['sort-by-size', plain]
            ]);
            assert.strictEqual(addGitSearchPreviews(aliases, repo, tools, false).length, 4);
            assert.strictEqual(aliases.get('sort-by-size'), plain);
            const script = path.join(fixture, 'gfind-file');
            fs.writeFileSync(script, withGitSearchPreview('gfind-file', LegacyBody, repo, tools, true));
            const run = (shell: string, args: string[], marker: boolean, gitArgs = '', result = '0', standalone = false, name = 'gfind-file', cwd = nested) => {
                const launch = standalone ? `${shell} ${quotePosixArgument(script)} "$@"` : `eval '${name} "$@"'`;
                const code = `
if [ -n "$BASH_VERSION" ]; then shopt -s expand_aliases; fi
msr() { printf 'legacy:<%s>\\n' "$@"; return 7; }
${standalone ? 'export -f msr' : aliases.get(name)}
${launch}
result=$?
printf 'cwd:%s\\n' "$PWD"
exit "$result"
`;
                return spawnSync(shell, ['-c', code, 'test', ...args], {
                    cwd, encoding: 'utf8',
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
                for (const result of [run(shell, ['-l'], true), run(shell, ['-x', 'sample'], false),
                    run(shell, ['-x', 'sample'], true, '--recurse-submodules'), run(shell, ['-x', 'sample', '-R'], true),
                    run(shell, ['-x', 'sample'], true, '', '0', false, 'gfind-file', fixture)]) {
                    assert.strictEqual(result.status, 7, result.stderr);
                    assert.ok(result.stdout.startsWith('legacy:<-w>\n'));
                }
                const small = run(shell, ['-x', 'word', '--sp', 'two dirs', '--nt', '^#', '-H', '3', '-k', '9'], true, '', '0', false, 'gfind-small');
                assert.strictEqual(small.status, 0, small.stderr);
                assert.ok(small.stdout.includes('<--s1>\n<1B>\n<--s2>\n<1.6MB>\n'));
                assert.ok(small.stdout.includes('<--sp>\n<two dirs>\n') && small.stdout.includes('<-k>\n<9>\n'));
                assert.ok(!small.stdout.includes('<4096>'));
                const top = run(shell, ['-H', '3', '--sum'], true, '', '0', false, 'gfind-top-type');
                assert.strictEqual(top.status, 3, top.stderr);
                assert.ok(top.stdout.includes('<-l>\n<-PAC>\n<--xd>\n<-k>\n<18>'));
                assert.ok(top.stdout.includes('reducer:\n<nul>') && top.stdout.includes('<-H>\n<3>\n<--sum>\n'));
                const sort = run(shell, ['--dsc', '-H', '3'], true, '', '0', false, 'gsort-code-by-size');
                assert.strictEqual(sort.status, 0, sort.stderr);
                assert.ok(sort.stdout.includes('<-f>\n<[.]ts$>\n<--xd>\n<--sz>\n<--wt>\n<-l>'));
            }
            const standalone = run('/bin/bash', ['-x', 'sample'], true, '', '2', true);
            assert.strictEqual(standalone.status, 2, standalone.stderr);
            assert.ok(standalone.stdout.startsWith(`preview:${repo}\n`));
        } finally {
            fs.rmSync(fixture, { recursive: true, force: true });
        }
    });
});
