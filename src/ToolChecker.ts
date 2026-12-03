import { getConfigValueOfActiveProject } from "./configUtils";
import { DefaultWorkspaceFolder, GetCommandOutput, HomeFolder, Is64BitOS, IsDarwinArm64, IsDebugMode, IsLinuxArm64, IsWindows, OutputChannelName, getActiveFilePath, getCommandToSetFinalTipVar, getRunTipFileCommand, isNullOrEmpty } from "./constants";
import { CookAliasArgs, cookCmdShortcutsOrFile } from "./cookCommandAlias";
import { FileExtensionToMappedExtensionMap, getConfig } from "./dynamicConfig";
import { TerminalType } from "./enums";
import { createDirectory, isDirectory, isFileExists } from "./fileUtils";
import { DefaultMessageLevel, MessageLevel, checkIfSupported, outputDebugByTime, outputErrorByTime, outputInfoByDebugModeByTime, outputInfoByTime, outputInfoQuietByTime, outputKeyInfo, outputKeyInfoByTime, outputWarnByTime, updateOutputChannel } from "./outputUtils";
import { getActivePreviewTools, quotePosixArgument } from './previewTools';
import { getRunCmdTerminal, runRawCommandInTerminal } from "./runCommandUtils";
import { DefaultTerminalType, IsLinuxTerminalOnWindows, IsWindowsTerminalOnWindows, checkAddFolderToPath, getCmdAliasSaveFolder, getHomeFolderForLinuxTerminalOnWindows, getTerminalShellExePath, getTipFileDisplayPath, isBashTerminalType, isLinuxTerminalOnWindows, isTerminalUsingWindowsUtils, isToolExistsInPath, isWindowsTerminalOnWindows, toCygwinPath, toTerminalPath } from "./terminalUtils";
import { SourceHomeUrlArray, getDownloadUrl, getFileMd5, getHomeUrl, getSetToolEnvCommand, updateToolNameToPathMap } from "./toolSource";
import { checkToolUpdates } from './toolUpdateCheck';
import { PathEnvName, getElapsedSecondsToNow, getErrorMessage, quotePaths, runCommandGetOutput } from "./utils";
import path = require('path');
import fs = require('fs');
import ChildProcess = require('child_process');

const TipUrl = "https://marketplace.visualstudio.com/items?itemName=qualiu.vscode-msr";

const DefaultNonWindowsSuffix = IsWindows ? '' : ('-' + GetCommandOutput('uname -m') + '.' + GetCommandOutput('uname -s')).toLowerCase();
const DefaultNameSuffix = IsWindows ? (Is64BitOS ? '.exe' : '-Win32.exe')
  : (IsLinuxArm64 || IsDarwinArm64
    ? DefaultNonWindowsSuffix
    : (Is64BitOS ? '.gcc48' : '-i386.gcc48') // legacy naming
  );

// Windows msr.exe/nin.exe patched with a UTF-8 manifest (<activeCodePage>UTF-8</activeCodePage>) so CJK
// command-line args are not truncated by a non-UTF-8 ANSI code page. The patch changes the file checksum,
// so treat these as equivalent-to-latest to avoid false "new version" prompts. Re-derive after any official
// build bump (patched hash = patched stock binary), then append the new value here.
const KnownExtraUpToDateExeMd5 = new Map<string, Set<string>>([
  ['msr', new Set<string>(['15dad8157ffd6d6bb3c5d4d02769045e'])],
  ['nin', new Set<string>(['547258a52990886c8bcd0654baec59cc'])],
]);
const TerminalTypeToSourceExtensionMap = new Map<TerminalType, string>()
  .set(TerminalType.CMD, '.exe')
  .set(TerminalType.PowerShell, DefaultNameSuffix)
  .set(TerminalType.MinGWBash, '.exe')
  .set(TerminalType.CygwinBash, '.cygwin')
  .set(TerminalType.LinuxBash, DefaultNameSuffix)
  .set(TerminalType.WslBash, '.gcc48')
  ;

function getToolNameTail(terminalType: TerminalType): string {
  if (IsLinuxArm64 || IsDarwinArm64) {
    //return '-' + process.arch.toLowerCase() + '.' + process.platform.toLowerCase();
    return DefaultNameSuffix;
  }

  return TerminalTypeToSourceExtensionMap.get(terminalType) || '.exe';
}

// input msr / nin 
function getToolName(pureExeName: string, terminalType: TerminalType): string {
  return pureExeName + getToolNameTail(terminalType);
}

let GoodSourceUrlIndex = 0; // use it if succeeded
let MsrHelpText = '';
let NinHelpText = '';
const GetSearchDepthRegex: RegExp = /\s+(-k|--max-depth)\s+\d+/;
const GetTimeoutRegex: RegExp = /\s+--timeout\s+(-?\d+)/;
const ForwardSlashSupportCache = new Map<string, boolean>();

export let IsTimeoutSupported: boolean = false;
export let IsForwardingSlashSupportedOnWindows = true;
export let IsUniformSlashSupported = false;
export let IsOutputColumnSupported = false;
export let IsFileTimeOffsetSupported = false;
export let IsNotCheckInputPathSupported = false;
let OutputToStderrArg = '';
let KeepColorArg = '';

export function AddOutputToStderrArg(command: string): string {
  if (isNullOrEmpty(OutputToStderrArg)) {
    return command;
  }
  return command + ' ' + OutputToStderrArg;
}

export function AddKeepColorArg(command: string): string {
  if (isNullOrEmpty(KeepColorArg)) {
    return command;
  }
  return command + ' ' + KeepColorArg;
}

export function setTimeoutInCommandLine(command: string, timeoutSeconds: number) {
  if (timeoutSeconds > 0 && IsTimeoutSupported) {
    return setArgValueInCommandLine(command, GetTimeoutRegex, '--timeout', timeoutSeconds.toString());
  }
  return command;
}

export function setOutputColumnIndexInCommandLine(command: string) {
  if (IsOutputColumnSupported && !command.includes(' --out-index')) {
    command = command.trimRight() + " --out-index"
  }
  return command;
}

export function setNotCheckInputPathInCommandLine(command: string, findRegex: RegExp = /\b(msr -w \S+)/g) {
  if (IsNotCheckInputPathSupported && !command.includes(' --no-check')) {
    command = command.replace(findRegex, "$1 --no-check");
  }
  return command;
}

export function setSearchDepthInCommandLine(command: string, maxDepth: number) {
  return setArgValueInCommandLine(command, GetSearchDepthRegex, '-k', maxDepth.toString());
}

export function setArgValueInCommandLine(commandLine: string, getArgRegex: RegExp, argName: string, argValue: string): string {
  const match = getArgRegex.exec(commandLine);
  if (match) {
    commandLine = commandLine.replace(getArgRegex, ' ' + argName + ' ' + argValue);
  } else {
    commandLine = commandLine.trimRight() + ' ' + argName + ' ' + argValue;
  }
  return commandLine;
}

export function isArgSupported(argName: string, toolName = 'msr'): boolean {
  const isLongArgName = argName.startsWith('--') || (!argName.startsWith('-') && argName.length > 1);
  const regex = new RegExp((isLongArgName ? '^\\s*--' : '^\\s*-') + argName.replace(/^-+/, '') + "\\s", 'm');
  return regex.test(toolName === 'msr' ? MsrHelpText : NinHelpText);
}

type ToolCommandRunner = (command: string, args: string[], options: ChildProcess.SpawnSyncOptionsWithStringEncoding) =>
  ChildProcess.SpawnSyncReturns<string>;

export function readToolBuildTime(exePath: string, toolName: 'msr' | 'nin', run: ToolCommandRunner = ChildProcess.spawnSync): Date | undefined {
  const result = run(exePath, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  if (result.error || result.status !== 0) {
    return undefined;
  }
  const match = /^(msr|nin) (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})(?:\r?\n|$)/.exec(result.stdout || '');
  if (!match || match[1] !== toolName) {
    return undefined;
  }
  const buildTime = new Date(match[2] + 'T' + match[3] + match[4] + ':' + match[5]);
  return Number.isFinite(buildTime.getTime()) ? buildTime : undefined;
}

export function checkForwardSlashSupportOnWindows(exePath: string, runProbe: ToolCommandRunner = ChildProcess.spawnSync): boolean {
  // Timestamped --version output identifies the new tool generation.
  if (readToolBuildTime(exePath, 'msr', runProbe)) {
    return true;
  }
  const fullPath = path.resolve(exePath);
  const forwardPath = fullPath.replace(/\\/g, '/');
  const pathPattern = '^' + forwardPath.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&') + '$';
  const result = runProbe(exePath, ['-p', fullPath, '-l', '--pp', pathPattern, '-PAC'],
    { encoding: 'utf8', timeout: 5000, windowsHide: true });
  if (result.error) {
    outputDebugByTime('Cannot verify Windows forward-slash support: ' + result.error.message);
    return false;
  }
  return result.status === 1
    && (result.stdout || '').trim().replace(/\\/g, '/').toLowerCase() === forwardPath.toLowerCase();
}

let HasTriedDownloading = false;

export class ToolChecker {
  public IsToolExists = false;
  public MsrExePath: string = '';
  private terminalType: TerminalType;
  private autoDownload: boolean;
  private isTerminalOfWindows: boolean;
  private hasDownloaded: boolean = false;

  constructor(terminalType: TerminalType = DefaultTerminalType, autoDownload = true) {
    this.terminalType = terminalType;
    this.autoDownload = autoDownload;
    this.isTerminalOfWindows = isWindowsTerminalOnWindows(this.terminalType);
  }

  public checkAndDownloadTool(pureExeName: string): [boolean, string] {
    const preview = getActivePreviewTools();
    if (preview && (pureExeName === 'msr' || pureExeName === 'nin')) {
      this.updateHelpText(pureExeName, preview[pureExeName]);
      return [true, preview[pureExeName]];
    }
    const [isExisted, exePath] = isToolExistsInPath(pureExeName, this.terminalType);
    const exeName = this.getSourceExeName(pureExeName);
    outputDebugByTime((isExisted ? 'Found ' + exeName + ' = ' + exePath : 'Not found ' + exeName + ', will download it.'));
    if (isExisted) {
      this.setEnvironmentForTool();
      this.updateHelpText(pureExeName, exePath);
      return [isExisted, exePath];
    }

    return this.autoDownloadTool(pureExeName);
  }

  private updateHelpText(pureExeName: string, exePath: string) {
    const helpText = ChildProcess.spawnSync(exePath, ['-h', '-C'], { encoding: 'utf8', timeout: 5000, windowsHide: true }).stdout || '';
    if (pureExeName === 'msr') {
      MsrHelpText = helpText;
      if (IsWindows) {
        let supported = ForwardSlashSupportCache.get(exePath);
        if (supported === undefined) {
          supported = checkForwardSlashSupportOnWindows(exePath);
          ForwardSlashSupportCache.set(exePath, supported);
        }
        IsForwardingSlashSupportedOnWindows = supported;
      }
      IsTimeoutSupported = isArgSupported('--timeout', 'msr');
      IsOutputColumnSupported = MsrHelpText.includes('--out-index');
      IsFileTimeOffsetSupported = MsrHelpText.includes('time or ago');
      IsNotCheckInputPathSupported = MsrHelpText.includes("--no-check");
      OutputToStderrArg = isArgSupported('--to-stderr', 'msr') ? '--to-stderr' : '';
      KeepColorArg = isArgSupported('--keep-color', 'msr') ? '--keep-color' : '';
      IsUniformSlashSupported = isArgSupported('--unix-slash', 'msr');
    } else {
      NinHelpText = helpText;
    }
  }

  public getCheckDownloadCommandsForLinuxBashOnWindows(pureExeName: string = 'msr', forceCheckDownload: boolean = false): string {
    // others have already checked and downloaded.
    if (TerminalType.CygwinBash !== this.terminalType && TerminalType.WslBash !== this.terminalType) {
      if (!forceCheckDownload) {
        return '';
      }
    }

    const [downloadCmd, targetExePath] = this.getDownloadCommandAndSavePath(pureExeName, '~/', GoodSourceUrlIndex);
    const exportCommand = 'export PATH=~:$PATH';
    const checkExistCommand = 'ls -al ' + targetExePath + ' 2>/dev/null | grep -E "^-[rw-]*?x.*?/' + pureExeName + '\\s*$"';
    const firstCheck = 'which ' + pureExeName + ' 2>/dev/null | grep -E "/' + pureExeName + '$" >/dev/null';
    const lastCheck = '( ' + checkExistCommand + ' || ( ' + downloadCmd + ' && ' + exportCommand + ' ) )';
    return firstCheck + ' || ' + lastCheck;
  }

  private getSourceExeName(pureExeName: string): string {
    return getToolName(pureExeName, this.terminalType);
  }

  private getSaveExeName(pureExeName: string) {
    return pureExeName + (this.isTerminalOfWindows ? '.exe' : '');
  }

  private getTempSaveExePath(pureExeName: string): string {
    const saveExeName = this.getSaveExeName(pureExeName);
    const folder = isLinuxTerminalOnWindows(this.terminalType) ? getHomeFolderForLinuxTerminalOnWindows() : HomeFolder;
    const savePath = path.join(toTerminalPath(folder, this.terminalType), saveExeName);
    return this.isTerminalOfWindows ? savePath : savePath.replace(/\\/g, '/');
  }

  private getDownloadCommandAndSavePath(pureExeName: string, saveExePath: string = '', useUrlIndex: number = 0): [string, string] {
    const sourceExeName = this.getSourceExeName(pureExeName);
    const sourceUrl = getDownloadUrl(sourceExeName, useUrlIndex);
    const [IsExistIcacls] = this.isTerminalOfWindows ? isToolExistsInPath('icacls', this.terminalType) : [false, ''];
    if (isNullOrEmpty(saveExePath)) {
      saveExePath = this.getTempSaveExePath(pureExeName);
    } else if (saveExePath.endsWith('/') || saveExePath === '~') {
      saveExePath = this.isTerminalOfWindows
        ? path.join(saveExePath, pureExeName)
        : saveExePath.replace(/\/$/, '') + "/" + pureExeName;
    }

    const tmpSaveExePath = saveExePath + '.tmp';
    const quotedTmpSavePath = quotePaths(tmpSaveExePath);
    saveExePath = saveExePath.startsWith('"') ? saveExePath : quotePaths(saveExePath);

    const isBashTerminal = isBashTerminalType(this.terminalType);
    const [isWgetExists] = isToolExistsInPath(this.isTerminalOfWindows ? "wget.exe" : "wget", this.terminalType);
    const [isCurlExists] = isBashTerminal && IsWindows ? [true] : isToolExistsInPath(this.isTerminalOfWindows ? "curl.exe" : "curl", this.terminalType);
    const wgetHelpText = isWgetExists ? runCommandGetOutput('wget --help') : '';
    const wgetArgs = wgetHelpText.includes('--no-check-certificate') ? ' --no-check-certificate' : '';
    const commonDownloadCommand = isCurlExists || TerminalType.CygwinBash === this.terminalType
      ? 'curl --silent --show-error --fail "' + sourceUrl + '" -o ' + quotedTmpSavePath
      : 'wget --quiet "' + sourceUrl + '" -O ' + quotedTmpSavePath + wgetArgs // + ' --timeout 30'
      ;
    const PowerShellExeName = isTerminalUsingWindowsUtils(this.terminalType) ? 'Powershell' : 'pwsh';
    const lastResortCommand = PowerShellExeName + ' -Command "' + (this.isTerminalOfWindows ? '' : "\\") + '$ProgressPreference = \'SilentlyContinue\'; [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; '
      + "Invoke-WebRequest -Uri '" + sourceUrl + "' -OutFile " + quotePaths(tmpSaveExePath, "'") + '"';

    const downloadCommand = isWgetExists || isCurlExists
      ? commonDownloadCommand
      : lastResortCommand;

    const renameFileCommand = this.isTerminalOfWindows
      ? 'move /y ' + quotedTmpSavePath + ' ' + saveExePath
      : 'mv -f ' + quotedTmpSavePath + ' ' + saveExePath;

    const setExecutableCommand = this.isTerminalOfWindows
      ? (IsExistIcacls ? 'icacls ' + saveExePath + ' /grant %USERNAME%:RX' : '')
      : 'chmod +x ' + saveExePath;
    const command = downloadCommand + ' && ' + renameFileCommand + ' && ' + setExecutableCommand;
    return [command, saveExePath];
  }

  public toRunnableToolPath(commandLine: string) {
    const preview = getActivePreviewTools();
    if (preview && this.MsrExePath === preview.msr) {
      return commandLine.replace(/^msr(?=\s)/, () => quotePosixArgument(preview.msr));
    }
    const TmpMsrExePath = this.getTempSaveExePath('msr');
    if (this.MsrExePath === TmpMsrExePath) {
      return quotePaths(TmpMsrExePath) + commandLine.replace(/^msr\s+/, ' ');
    } else {
      return commandLine;
    }
  }

  public checkToolAndInitRunCmdTerminal() {
    if (!this.checkSearchToolExists()) {
      return;
    }

    const config = getConfig();
    const shouldActivate = config.UseGitIgnoreFile || isNullOrEmpty(DefaultWorkspaceFolder);// || !getGitIgnore(DefaultWorkspaceFolder).Valid;
    if (shouldActivate && PlatformToolChecker.IsToolExists) {
      const activePath = getActiveFilePath() || '';
      const extension = isNullOrEmpty(activePath) ? '' : path.parse(activePath).ext;
      const mappedExt = isNullOrEmpty(extension) ? '' : (FileExtensionToMappedExtensionMap.get(extension.substring(1)) || '');
      const checkProcessPattern = getConfigValueOfActiveProject('autoDisableFindDefinitionPattern', true);
      const tipFileDisplayPath = getTipFileDisplayPath(DefaultTerminalType);
      let setEnVarCommand = getCommandToSetFinalTipVar(IsWindowsTerminalOnWindows, mappedExt, !isNullOrEmpty(checkProcessPattern), IsUniformSlashSupported, IsNotCheckInputPathSupported, getConfig().AutoUpdateSearchTool);
      const replaceCmd = this.isTerminalOfWindows ? `-x :: -o @` : `-x '#' -o ''`;
      const tipCommand = getRunTipFileCommand(tipFileDisplayPath, `${replaceCmd} -t Faster`) + (this.isTerminalOfWindows ? ' 2>nul' : ' 2>/dev/null');
      // Use msr to discard tmp variables after execution
      runRawCommandInTerminal(`msr -XA -z "${setEnVarCommand + ' ' + tipCommand}"`);
    }

    this.checkAndDownloadTool('nin');
  }

  // Always check tool exists if not exists in previous check, avoid need reloading.
  public checkSearchToolExists(forceCheck: boolean = false): boolean {
    if (this.IsToolExists && !forceCheck) {
      return true;
    }

    const preview = getActivePreviewTools();
    if (preview) {
      this.MsrExePath = preview.msr;
      this.updateHelpText('msr', preview.msr);
      this.IsToolExists = true;
      return true;
    }

    [this.IsToolExists, this.MsrExePath] = isToolExistsInPath('msr', this.terminalType);

    if (!checkIfSupported()) {
      return false;
    }

    if (!this.IsToolExists) {
      const sourceExeName = this.getSourceExeName('msr');
      outputErrorByTime('Not found ' + sourceExeName + ' in ' + PathEnvName + ' for ' + TerminalType[this.terminalType] + ' terminal:');
      outputErrorByTime('Please download it (just copy + paste the command line) follow: https://github.com/qualiu/vscode-msr/blob/master/README.md#more-freely-to-use-and-help-you-more');

      if (this.autoDownload) {
        if (HasTriedDownloading) {
          outputWarnByTime(`Skip downloading ${sourceExeName}, please download it manually, or reload to auto download.`);
        } else {
          HasTriedDownloading = true;
          [this.IsToolExists, this.MsrExePath] = this.autoDownloadTool('msr');
        }
      }
    }
    if (this.IsToolExists) {
      this.updateHelpText('msr', this.MsrExePath);
      outputDebugByTime('Found msr = ' + this.MsrExePath + ' , will check new version ...');
      if (this.hasDownloaded) {
        cookCmdShortcutsOrFile({ FilePath: getActiveFilePath(), ForProject: true, Terminal: getRunCmdTerminal(), IsNewlyCreated: true } as CookAliasArgs);
      }
      void this.checkToolNewVersion();
    }

    return this.IsToolExists;
  }

  private autoDownloadTool(pureExeName: string): [boolean, string] {
    const tmpSaveExePath = this.getTempSaveExePath(pureExeName);
    const sourceExeName = this.getSourceExeName(pureExeName);
    const saveExeName = isWindowsTerminalOnWindows(this.terminalType) ? pureExeName + '.exe' : pureExeName;
    const targetExePath = path.join(path.dirname(tmpSaveExePath), saveExeName);

    if (!isFileExists(tmpSaveExePath)) {
      updateOutputChannel(MessageLevel.WARN);
      if (!this.tryAllSourcesToDownload(pureExeName, sourceExeName, tmpSaveExePath, targetExePath)) {
        runRawCommandInTerminal(`echo "Tried ${SourceHomeUrlArray.length} sources, please download ${sourceExeName} follow: ${TipUrl}"`)
        return [false, ''];
      }
    }
    updateOutputChannel(DefaultMessageLevel, getConfig().IsQuiet);
    outputInfoByTime('Found existing tmp tool "' + sourceExeName + '": ' + targetExePath + ' , skip downloading.');
    this.addTmpExeToPath(pureExeName);
    return [true, targetExePath];
  }

  private tryAllSourcesToDownload(pureExeName: string, sourceExeName: string, tmpSaveExePath: string, targetExePath: string): boolean {
    for (let tryTimes = 0; tryTimes < SourceHomeUrlArray.length; tryTimes++) {
      const tryUrlIndex = GoodSourceUrlIndex + tryTimes;
      outputKeyInfoByTime(`Will try to download the tiny tool "${sourceExeName}" by command:`);
      runRawCommandInTerminal(`echo Trying to download ${sourceExeName} from source-${tryTimes + 1}, see doc: "${TipUrl}"`)
      const [downloadCommand, _] = this.getDownloadCommandAndSavePath(pureExeName, tmpSaveExePath, tryUrlIndex);
      outputKeyInfo(downloadCommand);
      if (isDirectory(tmpSaveExePath)) {
        const errorText = `echo "Found name conflict with directory: ${tmpSaveExePath} , please move the directory, or download ${sourceExeName} with command in ${OutputChannelName} in OUTPUT tab."`;
        runRawCommandInTerminal(errorText);
        outputErrorByTime(errorText);
        return false;
      }

      const saveFolder = path.dirname(tmpSaveExePath);
      if (saveFolder !== '~' && !createDirectory(saveFolder)) {
        outputErrorByTime('Failed to create save folder: ' + saveFolder + ' for ' + sourceExeName);
        continue;
      }

      const beginDownloadTime = new Date();
      try {
        let output = ChildProcess.execSync(downloadCommand, { timeout: 30 * 1000 }).toString();
        outputKeyInfo(output);
      } catch (err) {
        const costSeconds = getElapsedSecondsToNow(beginDownloadTime).toFixed(3);
        outputErrorByTime('Cost ' + costSeconds + 's: Failed to download ' + sourceExeName + ' : ' + err);
        outputErrorByTime('Please manually download ' + sourceExeName + ' and add its folder to ' + PathEnvName + ': ' + getDownloadUrl(sourceExeName));
        const otherSources = SourceHomeUrlArray.filter(a => !downloadCommand.includes(a)).map(a => getHomeUrl(a)).join(" 或者 ");
        outputErrorByTime('如果无法从github下载 ' + sourceExeName + ' 可试别处下载：' + otherSources + ' 或者 https://gitee.com/qualiu/msr/tree/master/tools/');
        continue;
      }

      if (!fs.existsSync(targetExePath)) {
        outputErrorByTime('Downloading completed but not found tmp tool "' + sourceExeName + '": ' + targetExePath);
        continue;
      }
      const costSeconds = getElapsedSecondsToNow(beginDownloadTime).toFixed(3);
      outputKeyInfoByTime('Cost ' + costSeconds + ' s: Successfully downloaded tmp tool "' + sourceExeName + '": ' + targetExePath);
      GoodSourceUrlIndex = tryUrlIndex % SourceHomeUrlArray.length;
      this.hasDownloaded = true;
      return true;
    }
    return false;
  }

  private addTmpExeToPath(pureExeName: string) {
    const saveExeName = this.getSaveExeName(pureExeName);
    const tmpSaveExePath = this.getTempSaveExePath(pureExeName);
    if (pureExeName === 'msr') {
      this.MsrExePath = tmpSaveExePath;
      updateToolNameToPathMap(this.terminalType, 'msr', tmpSaveExePath);
    } else if (pureExeName === 'nin') {
      updateToolNameToPathMap(this.terminalType, 'nin', tmpSaveExePath);
    }

    this.updateHelpText(pureExeName, tmpSaveExePath);

    const exeFolder = path.dirname(tmpSaveExePath);
    if (checkAddFolderToPath(exeFolder, this.terminalType)) {
      outputKeyInfoByTime('Temporarily added ' + saveExeName + ' folder: ' + exeFolder + ' to ' + PathEnvName);
      outputKeyInfoByTime('Suggest that add the folder to ' + PathEnvName + ' to freely use/call ' + pureExeName + ' everywhere (you can also copy/move "' + tmpSaveExePath + '" to a folder already in ' + PathEnvName + ').');
      if (this.isTerminalOfWindows) {
        // Set temporary PATH in terminal (fast), then run add-user-path.cmd async in background (slow)
        runRawCommandInTerminal(`set "PATH=%PATH%;${exeFolder};"`);
        const addUserPathScript = path.join(getCmdAliasSaveFolder(true, false, this.terminalType), 'add-user-path.cmd');
        if (fs.existsSync(addUserPathScript)) {
          ChildProcess.exec(`"${addUserPathScript}" "${exeFolder}"`, { windowsHide: true });
        }
      } else {
        const setEnvCommand = getSetToolEnvCommand(this.terminalType, [exeFolder], true);
        if (!isNullOrEmpty(setEnvCommand)) {
          runRawCommandInTerminal(setEnvCommand);
        }
      }
    }
  }

  private setEnvironmentForTool() {
    if (TerminalType.CygwinBash === this.terminalType) {
      const shellExe = getTerminalShellExePath();
      const shellExeFolder = path.dirname(shellExe);
      process.env['CYGWIN_ROOT'] = shellExeFolder.replace('\\', '\\\\');
      checkAddFolderToPath(shellExeFolder, TerminalType.CMD);
    }
  }

  private async checkToolNewVersion() {
    const trackCheckBeginTime = new Date();
    const installedPaths = new Map<string, string>();
    try {
      const result = await checkToolUpdates({
        now: trackCheckBeginTime,
        force: IsDebugMode,
        sources: SourceHomeUrlArray.map((_, index) => getDownloadUrl('md5.txt', index)),
        firstSource: GoodSourceUrlIndex,
        getInstalledTools: () => {
          if (!this.MsrExePath) {
            return [];
          }
          const [hasNin, ninExePath] = isToolExistsInPath('nin', this.terminalType);
          const binaries = [['msr', this.MsrExePath], ...(hasNin ? [['nin', ninExePath]] : [])];
          return binaries.map(([tool, exePath]) => {
            const name = this.getSourceExeName(tool);
            installedPaths.set(name, exePath);
            return { name, md5: getFileMd5(exePath), equivalentMd5: IsWindows ? KnownExtraUpToDateExeMd5.get(tool) : undefined };
          });
        },
        onSourceError: (url, error) => outputDebugByTime(`Failed to read source MD5 from ${url}: ${getErrorMessage(error)}`),
      });
      if (!result) {
        return;
      }
      GoodSourceUrlIndex = result.index;
      this.reportToolUpdates(result.tools, result.source, installedPaths);
      outputInfoByDebugModeByTime('Finished to check tool versions. Cost ' + getElapsedSecondsToNow(trackCheckBeginTime) + ' seconds.');
    } catch (error) {
      outputWarnByTime(`Could not check installed tool versions: ${getErrorMessage(error)}`);
    }
  }

  private reportToolUpdates(tools: readonly { name: string; current: string; latest: string; outdated: boolean }[], sourceMd5FileUrl: string, installedPaths: ReadonlyMap<string, string>) {
    const oldExeNames = new Set<string>();
    for (const { name, current, latest, outdated } of tools) {
      const exePath = installedPaths.get(name);
      if (outdated) {
        oldExeNames.add(name);
        outputKeyInfoByTime(`Found new version of ${name} which md5 = ${latest} , source-info = ${sourceMd5FileUrl}`);
        outputKeyInfoByTime(`Current ${name} md5 = ${current} , path = ${exePath}`);
      } else {
        outputInfoQuietByTime(`Great! Your ${name} is latest! md5 = ${latest} , exe = ${exePath} , sourceMD5 = ${sourceMd5FileUrl}`);
      }
    }
    const canAutoUpdateTool = getConfig().AutoUpdateSearchTool;
    if (oldExeNames.size > 0) {
      if (!canAutoUpdateTool) {
        outputKeyInfoByTime(`Found 'msr.autoUpdateSearchTool' = 'false', please manually update ${Array.from(oldExeNames).join(' + ')} by command below for ${TerminalType[this.terminalType]} terminal:`);
      }
      oldExeNames.forEach(exeName => {
        const pureExeName = exeName.replace(/^(\w+).*/, '$1');
        let currentExeSavePath = installedPaths.get(exeName) || '';
        if (TerminalType.CygwinBash === this.terminalType) {
          currentExeSavePath = toCygwinPath(currentExeSavePath);
        }
        const [downloadCommand, _] = this.getDownloadCommandAndSavePath(pureExeName, currentExeSavePath, GoodSourceUrlIndex);
        if (!canAutoUpdateTool) {
          outputKeyInfo(downloadCommand);
          return;
        }
        outputKeyInfoByTime(`Found 'msr.autoUpdateSearchTool' = true, will auto update ${currentExeSavePath}`);
        outputKeyInfo(downloadCommand);
        try {
          const stat = fs.lstatSync(currentExeSavePath);
          if (stat.isSymbolicLink()) {
            outputKeyInfoByTime('Skip auto updating link file: ' + currentExeSavePath);
            return;
          }
        } catch (err) {
          outputKeyInfoByTime('Failed to check if it is a link file: ' + currentExeSavePath);
          console.log(err);
          return;
        }
        runRawCommandInTerminal(downloadCommand);
      });
    }

  }
}

const LinuxToolChecker = new ToolChecker(DefaultTerminalType, false);
const PlatformToolChecker = new ToolChecker(IsWindows ? TerminalType.CMD : TerminalType.LinuxBash);
export const RunCommandChecker = TerminalType.CygwinBash === DefaultTerminalType ? LinuxToolChecker : PlatformToolChecker;

if (IsLinuxTerminalOnWindows && TerminalType.CygwinBash === DefaultTerminalType) {
  LinuxToolChecker.checkSearchToolExists();
}
