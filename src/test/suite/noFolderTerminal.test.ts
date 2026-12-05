import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import * as ts from 'typescript';
import * as os from 'os';
import { execFileSync, spawnSync } from 'child_process';

suite('No-folder terminal startup', () => {
    function start(isWindows: boolean, repo = '', recreate = false) {
        const sent: string[] = [];
        const cooked: any[] = [];
        const terminal = { name: 'MSR-RUN-CMD', sendText: (text: string) => sent.push(text), show: () => undefined };
        const dependencies: { [name: string]: any } = {
            vscode: { window: { terminals: [], createTerminal: () => terminal } },
            './constants': {
                IsWindows: isWindows, RunCmdTerminalName: terminal.name,
                getDefaultRepoFolderByActiveFile: () => repo, isNullOrEmpty: (value: string) => !value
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
        if (recreate) { moduleExports.disposeTerminal(); }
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

    for (const repo of ['', 'C:\\fixture\\repo']) {
        test(`Windows cooks ${repo ? 'project' : 'general'} aliases without a cached tip`, () => {
            const result = start(true, repo);
            assert.deepStrictEqual(result.sent, ['echo current-post-init', 'echo requested-search', 'echo second-search']);
            assert.strictEqual(result.cooked.length, 1);
            assert.strictEqual(result.cooked[0].ForProject, !!repo);
            assert.strictEqual(result.cooked[0].FilePath, repo);
        });
    }

    test('Windows recreates aliases after closing the MSR terminal', () => {
        const result = start(true, '', true);
        assert.strictEqual(result.cooked.length, 2);
    });
});

suite('Windows alias initialization scope', () => {
    function cook(onlyCookFile: boolean, forProject = true) {
        // Execute the production entry without importing the live VS Code host or running OS writes.
        const file = path.resolve(__dirname, '../../../src/cookCommandAlias.ts');
        const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
        const names = new Set(['CookAliasArgs', 'cookCmdShortcutsOrFile', 'getRegisterDoskeyCommand',
            'asyncAddUserPathToEnvForWindows', 'getCmdSessionPathCommand', 'getWindowsSessionPathCommand']);
        const declarations = source.statements.filter(node => {
            const name = (node as ts.FunctionDeclaration).name;
            return name && names.has(name.getText(source));
        }).map(node => node.getText(source)).join('\n');
        const commands: string[] = [];
        const persistent: string[] = [];
        const saved: string[] = [];
        const terminal = { name: 'MSR-RUN-CMD' };
        const reachedAliasGeneration = new Error('alias generation boundary');
        const context: any = {
            exports: {}, path: path.win32, process: { env: { PATH: 'C:\\fixture' } },
            RunCommandChecker: { IsToolExists: true },
            ChildProcess: { exec: (command: string) => persistent.push(command) },
            asyncSetJunkEnvForWindows: () => persistent.push('SETX'),
            fs: { existsSync: () => true }, IsWindows: true, RunCmdTerminalName: terminal.name,
            DefaultRepoFolderName: 'repo', DefaultRepoFolder: 'C:\\fixture\\repo',
            TerminalType: { CMD: 0, PowerShell: 1, Pwsh: 2, LinuxBash: 3 },
            MyConfig: { canUseGoodGitIgnore: () => false },
            isNullOrEmpty: (value: string) => !value,
            getShellExeAndTerminalType: () => ['cmd.exe', 0],
            isWindowsTerminalOnWindows: () => true, isPowerShellTerminal: () => false,
            getCmdAliasSaveFolder: (multiple: boolean, project: boolean) => project
                ? 'C:\\fixture\\temp' : multiple ? 'C:\\fixture\\alias scripts' : 'C:\\fixture',
            getToolExportFolder: () => 'C:\\fixture\\tools',
            createDirectory: () => true, toTerminalPath: (value: string) => value, toStoragePath: (value: string) => value,
            getRepoFolder: () => 'C:\\fixture\\repo', getRepoFolderName: () => 'repo',
            getProjectFolderKey: (value: string) => value, getAliasFileName: () => 'msr-cmd-alias.cmd',
            getGeneralCmdAliasFilePath: () => 'C:\\fixture\\alias files\\msr-cmd-alias.doskeys',
            quotePaths: (value: string) => value.includes(' ') ? `"${value}"` : value,
            getDisplayPathForBash: (value: string) => value, getSkipJunkPathEnvCommand: () => '',
            getBashFileHeader: () => '@echo off\r\n',
            getLoadAliasFileCommand: (value: string, windows: boolean) =>
                (windows && value.endsWith('doskeys') ? 'doskey /MACROFILE=' : '') + context.quotePaths(value),
            saveTextToFile: (target: string) => { saved.push(target); return true; },
            getCommandAliasMap: () => { throw reachedAliasGeneration; },
            outputDebugByTime: () => undefined, sendCommandToTerminal: (command: string) => commands.push(command)
        };
        vm.runInNewContext(ts.transpileModule(declarations, {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
        }).outputText, context, { filename: file });
        try {
            context.exports.cookCmdShortcutsOrFile({ ForProject: forProject, Terminal: terminal, OnlyCookFile: onlyCookFile });
        } catch (error) {
            if (forProject || error !== reachedAliasGeneration) { throw error; }
        }
        return { commands, persistent, saved, sessionPath: context.getWindowsSessionPathCommand };
    }

    test('project initialization loads aliases and PATH only in the target CMD', () => {
        const result = cook(false);
        assert.deepStrictEqual(result.persistent, []);
        assert.ok(result.saved.some(file => file.endsWith('.cmd')));
        assert.ok(result.commands.some(command => /^SET "PATH=(?!%PATH%)/i.test(command)
            && command.includes('alias scripts') && command.includes('tools')));
        assert.ok(result.commands.some(command => command.includes('msr-cmd-alias.cmd')));
    });

    test('general initialization does not start a persistent SETX update before generating aliases', () => {
        assert.deepStrictEqual(cook(false, false).persistent, []);
    });

    test('PowerShell selects a newly generated script before an older PATH script', function () {
        if (process.platform !== 'win32') { this.skip(); }
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msr-alias-priority-'));
        try {
            for (const [folder, value] of [['generated aliases', 'new'], ['old aliases', 'old']]) {
                fs.mkdirSync(path.join(root, folder));
                fs.writeFileSync(path.join(root, folder, 'msr-priority-probe.cmd'), `@echo ${value}\r\n`);
            }
            const setup = cook(false).sessionPath(path.join(root, 'generated aliases'), 1);
            const old = path.join(root, 'old aliases').replace(/'/g, "''");
            const actual = execFileSync('pwsh.exe', ['-NoLogo', '-NoProfile', '-Command',
                `$env:Path = '${old};' + $env:Path; ${setup}; msr-priority-probe`], { encoding: 'utf8' });
            assert.strictEqual(actual.trim(), 'new');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('OnlyCookFile never registers AutoRun or changes a terminal or user environment', () => {
        const result = cook(true);
        assert.deepStrictEqual(result.persistent, []);
        assert.deepStrictEqual(result.commands, []);
        assert.ok(result.saved.length > 0);
    });
    test('standalone CMD scripts initialize missing search defaults and preserve explicit values', function () {
        if (process.platform !== 'win32') { this.skip(); }
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msr-search-defaults-'));
        try {
            const cookFile = path.resolve(__dirname, '../../../src/cookCommandAlias.ts');
            const tree = ts.createSourceFile(cookFile, fs.readFileSync(cookFile, 'utf8'), ts.ScriptTarget.Latest, true);
            let writer = '';
            const visit = (node: ts.Node) => {
                if (ts.isFunctionDeclaration(node) && node.name?.text === 'writeOneAliasToFile') { writer = node.getText(tree); }
                ts.forEachChild(node, visit);
            };
            visit(tree);
            assert.ok(writer);
            const junkFile = path.resolve(__dirname, '../../../src/junkPathEnvArgs.ts');
            const junk = ts.createSourceFile(junkFile, fs.readFileSync(junkFile, 'utf8'), ts.ScriptTarget.Latest, true);
            const helpers = junk.statements.filter(node => ts.isFunctionDeclaration(node)
                && ['getSetEnvCommand', 'getJunkEnvCommandForTipFile'].includes(node.name?.text || ''));
            const context: any = {
                exports: {}, os, fs, path, isWindowsTerminal: true, singleScriptsSaveFolder: root,
                MyConfig: { AddEchoOffWhenCookingWindowsCommandAlias: '@echo off', SetVariablesToLocalScopeWhenCookingWindowsCommandAlias: 'setlocal' },
                getJunkPathEnvValue: () => ['--nd', 'node_modules'], SkipJunkPathEnvArgName: 'Skip_Junk_Name',
                SkipJunkPathEnvArgValue: 'Skip_Junk_Paths', GitRepoEnvName: 'GitRepoTmpName',
                SearchGitSubModuleEnvName: 'Git_List_Args', GitFileListExpirationTimeEnvName: 'Git_List_Expire', TmpGitFileListExpiration: '+1day',
                saveTextToFile: (file: string, text: string) => { fs.writeFileSync(file, text); return true; }
            };
            const declarations = helpers.map(node => node.getText(junk)).join('\n') + '\n' + writer;
            vm.runInNewContext(ts.transpileModule(declarations, {
                compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
            }).outputText, context);
            context.writeOneAliasToFile('probe', 'echo [%Skip_Junk_Name%][%Skip_Junk_Paths%]');
            const command = `""${path.join(root, 'probe.cmd')}""`;
            const clean = { ...process.env };
            for (const key of Object.keys(clean)) { if (/^Skip_Junk_(Name|Paths)$/i.test(key)) { delete clean[key]; } }
            const run = (env: NodeJS.ProcessEnv) => {
                const result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command],
                    { env, windowsVerbatimArguments: true, encoding: 'utf8' });
                if (result.error) { throw result.error; }
                assert.strictEqual(result.status, 0, result.stderr);
                return result.stdout.trim();
            };
            assert.strictEqual(run(clean), '[--nd][node_modules]');
            assert.strictEqual(run({ ...clean, Skip_Junk_Name: '--np', Skip_Junk_Paths: 'custom-filter' }), '[--np][custom-filter]');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

});
