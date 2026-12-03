import { before } from 'mocha';
import * as assert from 'assert';
import * as ChildProcess from 'child_process';
import * as path from 'path';
import { checkForwardSlashSupportOnWindows } from '../../ToolChecker';
import { TerminalType } from '../../enums';
import { GitIgnore } from '../../gitUtils';
// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';
import { checkConfigKeysInDoc, checkDuplicateDescription, validateRegexPatterns } from './configAndDocTest';
import { testForLoopCmdAlias, testEscapePercentForWindowsScript, testGitFormatPercentInScripts, testLinuxGeneralCmdAlias, testLinuxGeneralCmdAliasScript, testWindowsGeneralCmdAlias, testWindowsGeneralCmdAliasScript } from './cookCmdAliasTest';
import { testCmdTerminalWithBackSlash, testCmdTerminalWithForwardSlash, testLinuxTerminal, testNotSkipDotPaths, testOmitExemptions } from './gitIgnoreTest';
import { testHasSpecificDefinitionConfig, testShouldGenerateDefinitionAlias, testRgfindAliasGeneration } from './cookCmdAliasTest';
import { testEscapeRegex, testEscapeRegexForFindingCommands, testSpecialCaseReplacing } from './utilsTest';

suite('Windows forward-slash capability detection', () => {
    const exePath = path.resolve('tools [preview]', 'msr.exe');
    const result = (status: number | null, stdout = '', error?: Error): ChildProcess.SpawnSyncReturns<string> =>
        ({ pid: 1, output: [null, stdout, ''], stdout, stderr: '', status, signal: null, error });

    test('Checks path-filter behavior without depending on help text', () => {
        for (const outputPath of [exePath, exePath.replace(/\\/g, '/')]) {
            let calls = 0;
            const runProbe = ((file: string, args: string[], options: ChildProcess.SpawnSyncOptionsWithStringEncoding) => {
                calls++;
                assert.strictEqual(file, exePath);
                assert.deepStrictEqual(args.slice(0, 4), ['-p', exePath, '-l', '--pp']);
                const pattern = new RegExp(args[4]);
                assert.ok(pattern.test(exePath.replace(/\\/g, '/')));
                assert.ok(!pattern.test(exePath.replace(/\\/g, '/').replace('msr.exe', 'msrXexe')));
                assert.strictEqual(args[5], '-PAC');
                assert.strictEqual(options.timeout, 5000);
                assert.strictEqual(options.windowsHide, true);
                return result(1, outputPath + '\r\n');
            });
            assert.strictEqual(checkForwardSlashSupportOnWindows(exePath, runProbe), true);
            assert.strictEqual(calls, 1);
        }
    });

    test('Falls back for unsupported filters, unexpected output, and execution failures', () => {
        for (const [label, probeResult] of [
            ['unsupported', result(0)],
            ['unexpected file', result(1, path.resolve('another.exe'))],
            ['unexpected count', result(2, exePath)],
            ['missing output', result(1)],
            ['timeout', result(null, '', new Error('ETIMEDOUT'))],
            ['failed execution', result(1, exePath, new Error('ENOENT'))],
        ] as const) {
            const runProbe = () => probeResult;
            assert.strictEqual(checkForwardSlashSupportOnWindows(exePath, runProbe), false, label);
        }
    });

    test('Preserves unsupported CMD filters and explicit backslash requests', () => {
        for (const [checkForwardSlash, supported, expected] of [
            [true, true, '/Bin/'],
            [true, false, String.raw`\\Bin\\`],
            [false, true, String.raw`\\Bin\\`],
        ] as const) {
            const parser = new GitIgnore('', true, true, '', TerminalType.CMD, checkForwardSlash, supported);
            assert.strictEqual(parser.getPattern('[Bb]in'), expected);
        }
    });
});

suite('Test-1: Basic utils test', () => {
    before(() => {
        vscode.window.showInformationMessage('Begin of testing basic utils.');
    });
    test('Test escaping Regex.', testEscapeRegex);
    test('Test escaping Regex for finding commands in terminal.', testEscapeRegexForFindingCommands);
    test('Test special cases replacing.', testSpecialCaseReplacing);
});

suite('Test-2: Configuration and doc test suite', () => {
    before(() => {
        vscode.window.showInformationMessage('Start testing configuration keys + keys in readme doc.');
    });

    test('Configuration keys can be read and Regex patterns are correct.', validateRegexPatterns);

    test('Keys referenced in readme doc must be defined in configuration.', checkConfigKeysInDoc);

    test('Check duplicate descriptions in config file.', checkDuplicateDescription);
});

suite('Test-3: Parsing .gitignore test', () => {
    before(() => {
        vscode.window.showInformationMessage('Will start parsing .gitignore test for terminals: CMD + MinGW + Cygwin + WSL + Bash.');
    });

    test('Parsing .gitignore with relative path for Linux terminal or Windows WSL/Cygwin/MinGW terminal.', () => {
        testLinuxTerminal();
    });

    test('Parsing .gitignore with relative path for Windows CMD terminal.', () => {
        testCmdTerminalWithBackSlash();
    });

    test('Parsing .gitignore omit exemptions.', () => {
        testOmitExemptions();
    });

    test('Parsing .gitignore not skip dot/dollar paths.', () => {
        testNotSkipDotPaths();
    });

    test('Parsing .gitignore with relative path + forwarding slash for Windows CMD terminal.', () => {
        testCmdTerminalWithForwardSlash();
    });
});

suite('Test-4: Cook each doskey/alias to a batch script file for Windows doskey', () => {
    test('Test Windows doskey/alias of one file.', testWindowsGeneralCmdAlias);
    test('Test Windows doskey/alias of multiple scripts.', testWindowsGeneralCmdAliasScript);
    test('Test Linux alias of multiple scripts.', testLinuxGeneralCmdAlias);
    test('Test Linux alias of multiple scripts.', testLinuxGeneralCmdAliasScript);
    test('Test use "%%x" for looping variable "%x" when cooking doskey/alias to files on Windows.', testForLoopCmdAlias);
    test('Test escape lone % to %% for batch script files (git format specifiers etc).', testEscapePercentForWindowsScript);
    test('Test git format % properly escaped in script files but not in doskeys.', testGitFormatPercentInScripts);
});

suite('Test-5: Alias generation control for find-xxx-def and rgfind-xxx', () => {
    test('Test hasSpecificDefinitionConfig detects extensions with definition patterns.', testHasSpecificDefinitionConfig);
    test('Test shouldGenerateDefinitionAlias controls find-xxx-def generation.', testShouldGenerateDefinitionAlias);
    test('Test rgfind-xxx alias generation based on extension pattern config.', testRgfindAliasGeneration);
});
