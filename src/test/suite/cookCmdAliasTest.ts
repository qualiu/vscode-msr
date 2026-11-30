import * as assert from 'assert';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { replaceForLoopVariableForWindowsScript, escapePercentForWindowsScript } from '../../commonAlias';
import { hasSpecificDefinitionConfig, shouldGenerateDefinitionAlias } from '../../configUtils';
import { duplicateSearchFileCmdAlias, getCommandAliasMap } from '../../cookCommandAlias';
import { getFindTopDistributionCommand, getSortCommandText } from '../../commands';
import { getCommandAliasText } from '../../commonAlias';
import { FindCommandType, TerminalType } from '../../enums';
import { addGitSearchPreviews } from '../../gitSearchPreview';

// Tail args: $* or $@ or ${@} or "${@}"
const TailArgsRegex: RegExp = /\$([\*@]|\{@\})\W*$/; // Linux + Windows-doskey-file
const LinuxFunctionTailArgsRegex: RegExp = /\$([\*@]|\{@\})\W*[\r\n]+/; // Linux-bash-file
const WindowsBatchScriptArg1Regex: RegExp = /%~?1\b/; // Windows-batch-file (.cmd or .bat)
const WindowsBatchScriptTailArgsRegex: RegExp = /%\*\W*$/; // Windows-batch-file (.cmd or .bat)
const IsForLoopExists: RegExp = /\bfor\s+\/[fl]\b(\s+".+?")?\s+%+[a-z]\s+in\s+\(/i;
const WindowsForLoopScriptArgRegex: RegExp = /%%[a-zA-Z]\b/; // Windows-batch-file (.cmd or .bat)
const WindowsAliasForLoopScriptArgRegex: RegExp = /[^\w%]%[a-zA-Z]\b/; // Windows-doskey-file

function checkWindowsForLoop(command: string, isScriptFile: boolean) {
  if (IsForLoopExists.test(command)) {
    if (isScriptFile) {
      assert.ok(WindowsForLoopScriptArgRegex.test(command));
    } else {
      assert.ok(WindowsAliasForLoopScriptArgRegex.test(command));
    }
  }
}

export function testWindowsGeneralCmdAlias() {
  const [map] = getCommandAliasMap(TerminalType.CMD, '', false, false);
  let alias = map.get('git-add-safe-dir') || '';
  assert.ok(alias.startsWith('git-add-safe-dir='));
  assert.ok(!TailArgsRegex.test(alias));
  checkWindowsForLoop(alias, false);

  alias = map.get('wcopy') || '';
  assert.ok(alias.startsWith('wcopy='));
  assert.ok(!TailArgsRegex.test(alias));
  assert.ok(alias.includes('$1'));
  checkWindowsForLoop(alias, false);

  alias = map.get('find-ref') || '';
  assert.ok(alias.startsWith('find-ref='));
  assert.ok(TailArgsRegex.test(alias));
  assert.ok(alias.includes('$1'));
  checkWindowsForLoop(alias, false);

  alias = map.get('sfs') || '';
  assert.ok(alias.startsWith('sfs='));
  assert.ok(TailArgsRegex.test(alias));
  assert.ok(!alias.includes('$1'));
  checkWindowsForLoop(alias, false);

  alias = map.get('add-user-path') || '';;
  assert.ok(alias.startsWith('add-user-path='));
  assert.ok(!alias.endsWith('$*'));
  assert.ok(!alias.includes('$1'));
  checkWindowsForLoop(alias, false);

  alias = map.get('reset-env') || '';
  assert.ok(alias.startsWith('reset-env='));
  assert.ok(alias.includes(String.raw`+ '^=\"'`));
  checkWindowsForLoop(alias, false);

  alias = map.get('reload-env') || '';
  assert.ok(alias.startsWith('reload-env='));
  assert.ok(alias.includes(String.raw`+ '^='`));
  checkWindowsForLoop(alias, false);

  alias = map.get('find-spring-ref') || '';
  assert.ok(alias.startsWith('find-spring-ref='));
  assert.ok(alias.includes('$1'));
  assert.ok(alias.includes('$2 $3 $4 $5 $6 $7 $8 $9'));
  checkWindowsForLoop(alias, false);
}

export function testWindowsGeneralCmdAliasScript() {
  const [map] = getCommandAliasMap(TerminalType.CMD, '', false, true);
  let alias = map.get('git-add-safe-dir') || '';
  assert.ok(!alias.startsWith('git-add-safe-dir='));
  assert.ok(!WindowsBatchScriptTailArgsRegex.test(alias));
  checkWindowsForLoop(alias, true);

  alias = map.get('wcopy') || '';
  assert.ok(!alias.startsWith('wcopy='));
  assert.ok(!WindowsBatchScriptTailArgsRegex.test(alias));
  assert.ok(WindowsBatchScriptArg1Regex.test(alias));
  checkWindowsForLoop(alias, true);

  alias = map.get('find-ref') || '';
  assert.ok(!alias.startsWith('find-ref='));
  assert.ok(WindowsBatchScriptTailArgsRegex.test(alias));
  assert.ok(WindowsBatchScriptArg1Regex.test(alias));
  checkWindowsForLoop(alias, true);

  alias = map.get('sfs') || '';
  assert.ok(!alias.startsWith('sfs='));
  assert.ok(WindowsBatchScriptTailArgsRegex.test(alias));
  assert.ok(!WindowsBatchScriptArg1Regex.test(alias));
  checkWindowsForLoop(alias, true);

  alias = map.get('add-user-path') || '';;
  assert.ok(!alias.startsWith('add-user-path='));
  assert.ok(!WindowsBatchScriptTailArgsRegex.test(alias));
  assert.ok(!WindowsBatchScriptArg1Regex.test(alias));
  assert.ok(alias.includes("'%*'.Trim"));
  checkWindowsForLoop(alias, true);

  alias = map.get('reset-env') || '';
  assert.ok(!alias.startsWith('reset-env='));
  assert.ok(alias.includes(String.raw`+ '^=\"'`));
  checkWindowsForLoop(alias, true);

  alias = map.get('reload-env') || '';
  assert.ok(!alias.startsWith('reload-env='));
  assert.ok(alias.includes(String.raw`+ '^='`));
  checkWindowsForLoop(alias, true);

  alias = map.get('find-spring-ref') || '';
  assert.ok(!alias.startsWith('find-spring-ref='));
  assert.ok(WindowsBatchScriptArg1Regex.test(alias));
  checkWindowsForLoop(alias, true);
}

export function testLinuxGeneralCmdAlias() {
  const [map] = getCommandAliasMap(TerminalType.LinuxBash, '', false, false);
  let alias = map.get('git-add-safe-dir') || '';
  assert.ok(alias.startsWith('alias git-add-safe-dir='));
  assert.ok(!TailArgsRegex.test(alias) && !LinuxFunctionTailArgsRegex.test(alias));

  alias = map.get('find-ref') || '';
  assert.ok(alias.startsWith('alias find-ref='));
  assert.ok(!TailArgsRegex.test(alias) && !LinuxFunctionTailArgsRegex.test(alias));
  assert.ok(alias.includes('$1'));

  alias = map.get('sfs') || '';
  assert.ok(alias.startsWith('alias sfs='));
  assert.ok(LinuxFunctionTailArgsRegex.test(alias));
  assert.ok(!alias.includes('$1'));

  alias = map.get('find-spring-ref') || '';
  assert.ok(alias.startsWith('alias find-spring-ref='));
  assert.ok(alias.includes('$1'));
  assert.ok(alias.includes('${@:2}'));

  if (process.platform !== 'win32') {
    const searchAliases = new Map([['find-file', map.get('find-file') || '']]);
    duplicateSearchFileCmdAlias('', TerminalType.LinuxBash, searchAliases, false, false);
    const body = searchAliases.get('gfind-file') || '';
    assert.ok(body.startsWith('alias gfind-file='));
    const probe = [
      'shopt -s expand_aliases',
      'function source() { return 73; }',
      'function popd() { echo unexpected-popd >&2; }',
      'function msr() { echo unexpected-search >&2; }',
      body,
      'gfind-file -x sample',
    ].join('\n');
    const result = spawnSync('/bin/bash', ['-c', probe], { encoding: 'utf8' });
    assert.strictEqual(result.status, 73, result.stderr);
    assert.strictEqual(result.stderr, '');

    for (const standalone of [false, true]) {
      const terminal = TerminalType.LinuxBash;
      const [generated] = getCommandAliasMap(terminal, '', true, standalone);
      const bodies: [string, string][] = [
        ['find-top-type', getFindTopDistributionCommand(true, true, true, FindCommandType.FindTopType)],
        ['find-top-folder', getFindTopDistributionCommand(true, true, true, FindCommandType.FindTopFolder)],
        ['sort-code-by-size', getSortCommandText(true, true, true, FindCommandType.SortCodeBySize, '', true)],
        ['sort-by-time', getSortCommandText(true, true, true, FindCommandType.SortByTime, '', true)]
      ];
      for (const [name, cmd] of bodies) {
        generated.set(name, getCommandAliasText(name, cmd, false, terminal, standalone, false, false));
      }
      duplicateSearchFileCmdAlias('', terminal, generated, true, standalone);
      const original = new Map(generated);
      addGitSearchPreviews(generated, '/repo', { msr: '/tool/msr', nin: '/tool/nin' }, standalone);
      for (const name of ['find-file', 'find-small', ...bodies.map(([name]) => name)]) {
        assert.strictEqual(generated.get(name), original.get(name), `Filesystem alias ${name} changed`);
        assert.ok(generated.get('g' + name)?.includes('--repos . --git-ls-args'), `${name} did not get a preview override: ${original.get('g' + name)}`);
      }
      assert.strictEqual(generated.get('rgfind-file'), original.get('rgfind-file'));
    }
  }
}

export function testLinuxGeneralCmdAliasScript() {
  const [map] = getCommandAliasMap(TerminalType.LinuxBash, '', false, true);
  let alias = map.get('git-add-safe-dir') || '';
  assert.ok(!alias.startsWith('alias '));
  assert.ok(!TailArgsRegex.test(alias));

  alias = map.get('find-ref') || '';
  assert.ok(!alias.startsWith('alias '));
  assert.ok(alias.includes('$1'));
  assert.ok(alias.includes('${@:2}'));

  alias = map.get('sfs') || '';
  assert.ok(!alias.startsWith('alias '));
  assert.ok(TailArgsRegex.test(alias));
  assert.ok(!alias.includes('$1'));

  alias = map.get('find-spring-ref') || '';
  assert.ok(!alias.startsWith('alias '));
  assert.ok(alias.includes('$1'));
  assert.ok(alias.includes('${@:2}'));

  if (process.platform !== 'win32') {
    checkCurrentBranchDiff(map.get('gdc-l') || '');
  }
}

function checkCurrentBranchDiff(script: string) {
  assert.ok(script);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-msr-current-diff-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const run = (...args: string[]) => spawnSync('/bin/bash', ['-c', script, 'gdc-l', ...args], { cwd: repo, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('symbolic-ref', 'HEAD', 'refs/heads/topic');
    fs.writeFileSync(path.join(repo, 'file with spaces.txt'), 'base\n');
    fs.writeFileSync(path.join(repo, 'other.txt'), 'base\n');
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'base');
    git('remote', 'add', 'mirror', '.');
    git('update-ref', 'refs/remotes/mirror/base', 'HEAD');
    git('branch', '--set-upstream-to=mirror/base');
    fs.appendFileSync(path.join(repo, 'file with spaces.txt'), 'changed\n');
    fs.appendFileSync(path.join(repo, 'other.txt'), 'changed\n');

    const tracked = run('--', 'file with spaces.txt');
    assert.strictEqual(tracked.status, 0, tracked.stderr);
    assert.strictEqual(tracked.stdout, 'file with spaces.txt\n');

    git('branch', '--unset-upstream');
    git('update-ref', 'refs/remotes/origin/topic', 'HEAD');
    const fallback = run();
    assert.strictEqual(fallback.status, 0, fallback.stderr);
    assert.strictEqual(fallback.stdout, git('diff', '--name-only', 'refs/remotes/origin/topic'));

    git('update-ref', '-d', 'refs/remotes/origin/topic');
    const missing = run();
    assert.notStrictEqual(missing.status, 0);
    assert.match(missing.stderr, /origin\/topic/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}


export function testForLoopCmdAlias() {
  const doskeyBodyToExpectedMap = new Map<string, string>()
    .set(
      `for /L %k in (1,1,3) do echo %k`,
      `for /L %%k in (1,1,3) do echo %%k`
    )
    .set(
      `for /f %a in ('xxx') do echo %a %A %B %b`,
      `for /f %%a in ('xxx') do echo %%a %A %B %b`
    )
    .set(
      `for /f "tokens=*" %a in ('xxx') do echo %a %A %B %b`,
      `for /f "tokens=*" %%a in ('xxx') do echo %%a %A %B %b`,
    )
    .set(
      `for /f "tokens=1,2,3" %a in ('xxx') do echo %a %b %c %A %B %C %d`,
      `for /f "tokens=1,2,3" %%a in ('xxx') do echo %%a %%b %%c %A %B %C %d`,
    )
    .set(
      `for /f "tokens=1,3" %a in ('xxx') do echo %a %b %c %d %A %B %C %a`,
      `for /f "tokens=1,3" %%a in ('xxx') do echo %%a %b %%c %d %A %B %C %%a`,
    )
    .set(
      String.raw`for /f "tokens=1,2,3" %a in ('xxx') do echo %a%b%c\%c/%b\%%a %d %A %B %C`,
      String.raw`for /f "tokens=1,2,3" %%a in ('xxx') do echo %%a%%b%%c\%%c/%%b\%%%a %d %A %B %C`,
    )
    .set(
      `for /f "tokens=1,3 delime=;" %a in ('xxx') do ( for /f "tokens=*" %d in ('loop2') do Loop1 %a %b %c Loop2 %d %D %e Mix %a-%b-%c-%d )`,
      `for /f "tokens=1,3 delime=;" %%a in ('xxx') do ( for /f "tokens=*" %%d in ('loop2') do Loop1 %%a %b %%c Loop2 %%d %D %e Mix %%a-%b-%%c-%%d )`,
    )
    .set(
      `for /f "tokens=1,3 delime=; " %a in ('xxx') do ( for /f %d in ('loop2') do Loop1 %a %b %c Loop2 %d %D %e Mix %a-%b-%c-%d )`,
      `for /f "tokens=1,3 delime=; " %%a in ('xxx') do ( for /f %%d in ('loop2') do Loop1 %%a %b %%c Loop2 %%d %D %e Mix %%a-%b-%%c-%%d )`,
    )
    .set(
      `for /f %a in ('dir /b *.txt') do ( for /f %b in ('dir /a:d /b %~dpa') do echo %~dpa%~nxb )`,
      `for /f %%a in ('dir /b *.txt') do ( for /f %%b in ('dir /a:d /b %%~dpa') do echo %%~dpa%%~nxb )`
    )
    .set(
      `for /L %k in (1,1,3) do ( echo %k && for /f %a in ('dir /b *.txt') do ( do echo %k: %~dpa ) )`,
      `for /L %%k in (1,1,3) do ( echo %%k && for /f %%a in ('dir /b *.txt') do ( do echo %%k: %%~dpa ) )`
    )
    ;

  doskeyBodyToExpectedMap.forEach((expected, doskey, _) => {
    const result = replaceForLoopVariableForWindowsScript(doskey);
    console.info('doskey   = ' + doskey);
    console.info('Result   = ' + result);
    console.info('Expected = ' + expected);
    assert.strictEqual(result, expected || '');
    console.info('');
  });
}

// Test escapePercentForWindowsScript: Git format specifiers and other lone % must be doubled in .cmd scripts
export function testEscapePercentForWindowsScript() {
  const inputToExpectedMap = new Map<string, string>()
    // Git format specifiers: %Y %m %d %H %M %S %z %ad %an %s should be doubled
    .set(
      String.raw`git --no-pager log --date=format-local:"%Y-%m-%d %H:%M:%S %z" --pretty=format:"%H %ad %an %s" --grep=%*`,
      String.raw`git --no-pager log --date=format-local:"%%Y-%%m-%%d %%H:%%M:%%S %%z" --pretty=format:"%%H %%ad %%an %%s" --grep=%*`
    )
    // glcc-style: msr -o with git format inside, $* already replaced to %*
    .set(
      String.raw`git rev-parse --abbrev-ref HEAD | msr -t "(.+)" -o "git --no-pager log --date=format-local:\"%Y-%m-%d %H:%M:%S %z\" --pretty=format:\"%H %ad %an %s\" --name-only \1 %*" -XIM --to-stderr --keep-color`,
      String.raw`git rev-parse --abbrev-ref HEAD | msr -t "(.+)" -o "git --no-pager log --date=format-local:\"%%Y-%%m-%%d %%H:%%M:%%S %%z\" --pretty=format:\"%%H %%ad %%an %%s\" --name-only \1 %*" -XIM --to-stderr --keep-color`
    )
    // %* and %1-%9 batch params must NOT be doubled
    .set(
      `msr -l --sz --wt -p %*`,
      `msr -l --sz --wt -p %*`
    )
    .set(
      `echo %1 %2 %~1 %~dp0`,
      `echo %1 %2 %~1 %~dp0`
    )
    // %ENVVAR% matched pairs must NOT be doubled
    .set(
      String.raw`git config --global --get-all safe.directory | msr -x %USERPROFILE% -M`,
      String.raw`git config --global --get-all safe.directory | msr -x %USERPROFILE% -M`
    )
    .set(
      String.raw`echo %CD%\%USERNAME%`,
      String.raw`echo %CD%\%USERNAME%`
    )
    // Already-doubled %% (for-loop vars) must NOT be re-doubled
    .set(
      `for /f "tokens=*" %%a in ('echo hello') do echo %%a`,
      `for /f "tokens=*" %%a in ('echo hello') do echo %%a`
    )
    // Mixed: for-loop %%a + env vars + lone % (git format)
    .set(
      String.raw`for /f "tokens=*" %%a in ('git log') do echo %%a %USERPROFILE% %H %ad`,
      String.raw`for /f "tokens=*" %%a in ('git log') do echo %%a %USERPROFILE% %%H %%ad`
    )
    // No % at all — unchanged
    .set(
      `echo hello world`,
      `echo hello world`
    )
    ;

  inputToExpectedMap.forEach((expected, input, _) => {
    const result = escapePercentForWindowsScript(input);
    console.info('Input    = ' + input);
    console.info('Result   = ' + result);
    console.info('Expected = ' + expected);
    assert.strictEqual(result, expected);
    console.info('');
  });
}

// Test that glcc/glc/git-find-commit scripts have properly escaped % for git format specifiers
export function testGitFormatPercentInScripts() {
  const [map] = getCommandAliasMap(TerminalType.CMD, '', false, true);
  const gitFormatAliases = ['glcc', 'glc', 'git-find-commit', 'git-find-content', 'git-find-creation', 'git-find-deletion', 'git-find-update'];
  for (const name of gitFormatAliases) {
    const alias = map.get(name) || '';
    assert.ok(alias.length > 0, `Alias ${name} should exist`);
    // Script must NOT have lone %Y, %m, %d, %H, %M, %S, %z, %ad, %an, %s (without preceding %)
    // They must be doubled: %%Y, %%m, etc.
    assert.ok(!(/(?<!%)%Y(?!%)/.test(alias)), `${name} script should have %%Y not %Y`);
    assert.ok(!(/(?<!%)%H(?!%)/.test(alias.replace(/%H:/g, '%%H:'))), `${name} script should have %%H not %H in git format`);
    assert.ok(alias.includes('%%Y'), `${name} script must contain %%Y for git --date format`);
    assert.ok(alias.includes('%%ad'), `${name} script must contain %%ad for git --pretty format`);
    console.info(`${name} script: git format % properly escaped to %%`);
  }

  // Verify doskey (non-script) still has single % (no doubling needed)
  const [doskeyMap] = getCommandAliasMap(TerminalType.CMD, '', false, false);
  for (const name of gitFormatAliases) {
    const alias = doskeyMap.get(name) || '';
    assert.ok(alias.length > 0, `Doskey ${name} should exist`);
    assert.ok(alias.includes('%Y'), `Doskey ${name} must contain single %Y (not doubled)`);
    assert.ok(!alias.includes('%%Y'), `Doskey ${name} must NOT contain %%Y`);
    console.info(`${name} doskey: git format % correctly single (not doubled)`);
  }
}

// Test hasSpecificDefinitionConfig function
export function testHasSpecificDefinitionConfig() {
  // Extensions without specific definition config should return false
  assert.strictEqual(hasSpecificDefinitionConfig('', 'xyz', 'xyz'), false);
  assert.strictEqual(hasSpecificDefinitionConfig('', 'unknown', 'unknown'), false);
  
  // Common languages with definition patterns should return true
  // These are configured in package.json with specific definition patterns
  assert.strictEqual(hasSpecificDefinitionConfig('', 'cs', 'cs'), true);
  assert.strictEqual(hasSpecificDefinitionConfig('', 'java', 'java'), true);
  assert.strictEqual(hasSpecificDefinitionConfig('', 'py', 'py'), true);
  assert.strictEqual(hasSpecificDefinitionConfig('', 'go', 'go'), true);
  assert.strictEqual(hasSpecificDefinitionConfig('', 'cpp', 'cpp'), true);
  
  console.info('testHasSpecificDefinitionConfig passed');
}

// Test shouldGenerateDefinitionAlias function
export function testShouldGenerateDefinitionAlias() {
  const emptyRegex = new RegExp('^$');     // Disabled - matches nothing
  const allRegex = new RegExp('.');         // Enable all - matches any character
  const specificRegex = new RegExp('^(cs|java)$');  // Only cs and java
  
  // Case 1: Extension with specific definition config - always generates regardless of regex
  assert.strictEqual(shouldGenerateDefinitionAlias('', 'cs', 'cs', emptyRegex), true);
  assert.strictEqual(shouldGenerateDefinitionAlias('', 'java', 'java', emptyRegex), true);
  
  // Case 2: Extension without specific config + empty regex = no generation
  assert.strictEqual(shouldGenerateDefinitionAlias('', 'xyz', 'xyz', emptyRegex), false);
  assert.strictEqual(shouldGenerateDefinitionAlias('', 'txt', 'txt', emptyRegex), false);
  
  // Case 3: Extension without specific config + matching regex = generate
  assert.strictEqual(shouldGenerateDefinitionAlias('', 'xyz', 'xyz', allRegex), true);
  assert.strictEqual(shouldGenerateDefinitionAlias('', 'txt', 'txt', allRegex), true);
  
  // Case 4: Extension without specific config + specific regex
  assert.strictEqual(shouldGenerateDefinitionAlias('', 'md', 'md', specificRegex), false);
  
  console.info('testShouldGenerateDefinitionAlias passed');
}

// Test rgfind-xxx alias generation control
export function testRgfindAliasGeneration() {
  // Get the command alias map and check for rgfind-xxx patterns
  const [mapCmd] = getCommandAliasMap(TerminalType.CMD, '', false, false);
  const [mapLinux] = getCommandAliasMap(TerminalType.LinuxBash, '', false, false);
  
  // Check if any rgfind-xxx aliases exist (depends on CookRecursiveGitFindExtensionRegex config)
  const cmdRgfindAliases = Array.from(mapCmd.keys()).filter(k => k.startsWith('rgfind-'));
  const linuxRgfindAliases = Array.from(mapLinux.keys()).filter(k => k.startsWith('rgfind-'));
  
  console.info('CMD rgfind aliases count: ' + cmdRgfindAliases.length);
  console.info('Linux rgfind aliases count: ' + linuxRgfindAliases.length);
  
  // With default empty regex ('^$'), no rgfind-xxx should be generated
  // If config is changed to '.', rgfind-xxx will be generated for all find-xxx aliases
  // This test validates the mechanism works - actual count depends on configuration
  
  // Verify any generated rgfind aliases have proper format
  cmdRgfindAliases.forEach(alias => {
    const body = mapCmd.get(alias) || '';
    assert.ok(body.includes('for /f') || body.includes('for %'),
      'CMD rgfind alias should use for loop: ' + alias);
  });
  
  linuxRgfindAliases.forEach(alias => {
    const body = mapLinux.get(alias) || '';
    assert.ok(body.includes('for ') && body.includes(' in '),
      'Linux rgfind alias should use for loop: ' + alias);
  });
  
  console.info('testRgfindAliasGeneration passed');
}
