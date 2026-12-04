import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

suite('No-folder terminal startup', () => {
    function start(isWindows: boolean) {
        const sent: string[] = [];
        const cooked: any[] = [];
        const terminal = { name: 'MSR-RUN-CMD', sendText: (text: string) => sent.push(text), show: () => undefined };
        const dependencies: { [name: string]: any } = {
            vscode: { window: { terminals: [], createTerminal: () => terminal } },
            './constants': {
                IsWindows: isWindows, RunCmdTerminalName: terminal.name,
                getDefaultRepoFolderByActiveFile: () => '', isNullOrEmpty: (value: string) => !value
            },
            './configUtils': { getPostInitCommands: () => 'echo current-post-init' },
            './cookCommandAlias': { cookCmdShortcutsOrFile: (args: any) => cooked.push(args) },
            './outputUtils': { enableColorAndHideCommandLine: (text: string) => text, outputDebugByTime: () => undefined },
            './previewTools': { getActivePreviewTools: () => undefined },
            './gitSearchPreview': {},
            './enums': { TerminalType: {} },
            './terminalUtils': {
                getTipFileStoragePath: () => '/stale/tip.sh', getTipFileDisplayPath: () => '/stale/tip.sh',
                isWindowsTerminalOnWindows: () => isWindows, isLinuxTerminalOnWindows: () => false
            },
            './utils': { quotePaths: (text: string) => text },
            fs: { existsSync: () => true }
        };
        const moduleExports: any = {};
        const file = path.resolve(__dirname, '../../runCommandUtils.js');
        vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
            exports: moduleExports,
            require: (name: string) => Object.prototype.hasOwnProperty.call(dependencies, name) ? dependencies[name] : require(name)
        }, { filename: file });
        moduleExports.runCommandInTerminal('echo requested-search');
        moduleExports.runCommandInTerminal('echo second-search');
        return { sent: sent.map(text => text.trim().replace(/\s*;$/, '')), cooked, terminal };
    }

    test('POSIX initializes aliases once without executing a stale tip or replaying startup', () => {
        const result = start(false);
        assert.deepStrictEqual(result.sent, ['echo current-post-init', 'echo requested-search', 'echo second-search']);
        assert.strictEqual(result.cooked.length, 1);
        assert.strictEqual(result.cooked[0].Terminal, result.terminal);
        assert.strictEqual(result.cooked[0].IsNewlyCreated, true);
    });

    test('Windows retains its existing cached tip and does not cook POSIX aliases', () => {
        const result = start(true);
        assert.deepStrictEqual(result.sent, ['call /stale/tip.sh', 'echo current-post-init', 'echo requested-search', 'echo second-search']);
        assert.strictEqual(result.cooked.length, 0);
    });
});
