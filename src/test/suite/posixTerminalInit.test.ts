import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getInteractivePosixShell, getNativePosixAliasPathSetup } from '../../posixTerminalInit';
import { quotePosixArgument } from '../../previewTools';

suite('POSIX terminal alias initialization', () => {
    test('Prefers the configured executable and leaves unsupported terminals alone', () => {
        assert.strictEqual(getInteractivePosixShell('/bin/zsh', 'Project shell'), 'zsh');
        assert.strictEqual(getInteractivePosixShell(undefined, 'bash'), 'bash');
        assert.strictEqual(getInteractivePosixShell(undefined, 'pwsh'), 'pwsh');
        assert.strictEqual(getInteractivePosixShell('/bin/fish', 'zsh'), undefined);
        assert.strictEqual(getInteractivePosixShell(undefined, 'Build task'), undefined);
    });

    for (const shell of ['/bin/bash', '/bin/zsh']) {
        test(`Loads generated aliases in ${shell} without replaying or editing startup files`, function () {
            if (process.platform === 'win32' || !fs.existsSync(shell)) {
                this.skip();
            }
            const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'msr-init-'));
            try {
                const home = path.join(fixture, 'home dir');
                const dotDir = path.join(fixture, 'zsh dot dir');
                const tools = path.join(fixture, "tools with 'quotes' and $cash");
                const scripts = path.join(fixture, 'alias scripts');
                for (const folder of [home, dotDir, tools, scripts]) {
                    fs.mkdirSync(folder);
                }
                const homeBashrc = path.join(home, '.bashrc');
                const homeZshrc = path.join(home, '.zshrc');
                const configuredZshrc = path.join(dotDir, '.zshrc');
                const bashrc = 'printf "bashrc unexpectedly read\\n" >&2\n';
                const homeRc = 'printf "wrong zshrc unexpectedly read\\n" >&2\n';
                const zshrc = 'printf "zsh startup\\n"\n';
                fs.writeFileSync(homeBashrc, bashrc);
                fs.writeFileSync(homeZshrc, homeRc);
                fs.writeFileSync(configuredZshrc, zshrc);
                const tool = path.join(tools, 'msr');
                fs.writeFileSync(tool, '#!/bin/sh\nprintf "<%s>\\n" "$@"\nexit 3\n', { mode: 0o700 });
                const aliasFile = path.join(fixture, "generated 'alias' file");
                fs.writeFileSync(aliasFile, getNativePosixAliasPathSetup(tools, scripts) + "alias smoke-search='msr'\n");
                const isBash = shell === '/bin/bash';
                const result = spawnSync(shell, [...(isBash ? ['--noprofile', '--norc'] : []), '-ic', `
source ${quotePosixArgument(aliasFile)}
source ${quotePosixArgument(aliasFile)}
printf 'PATH=%s\\n' "$PATH"
eval 'smoke-search "$1"'
printf 'status=%s\\n' "$?"
`, 'smoke', 'space ; $HOME'], { encoding: 'utf8', env: { HOME: home, ZDOTDIR: dotDir, PATH: '/usr/bin:/bin', TERM: 'dumb' } });
                assert.strictEqual(result.status, 0, result.stderr);
                assert.deepStrictEqual(result.stdout.trim().split('\n'), [
                    ...(isBash ? [] : ['zsh startup']), `PATH=/usr/bin:/bin:${tools}:${scripts}`, '<space ; $HOME>', 'status=3'
                ]);
                assert.ok(!result.stderr.includes('unexpectedly read'), result.stderr);
                assert.strictEqual(fs.readFileSync(homeBashrc, 'utf8'), bashrc);
                assert.strictEqual(fs.readFileSync(homeZshrc, 'utf8'), homeRc);
                assert.strictEqual(fs.readFileSync(configuredZshrc, 'utf8'), zshrc);
            } finally {
                fs.rmSync(fixture, { recursive: true, force: true });
            }
        });
    }
});
