import { basename } from 'path';
import { quotePosixArgument } from './previewTools';

export function getInteractivePosixShell(shellPath: string | undefined, title: string): 'bash' | 'zsh' | 'pwsh' | undefined {
  const shell = basename(shellPath || title).trim().toLowerCase();
  if (shell === 'bash' || shell === 'zsh') {
    return shell;
  }
  if (shell === 'pwsh' || shell === 'powershell') {
    return 'pwsh';
  }
  return undefined;
}

export function getNativePosixAliasPathSetup(toolFolder: string, scriptFolder: string): string {
  const appendPath = (quotedFolder: string) =>
    `case ":\${PATH-}:" in *:${quotedFolder}:*) ;; *) export PATH="\${PATH:+$PATH:}"${quotedFolder} ;; esac`;
  return [
    ...Array.from(new Set([toolFolder, scriptFolder])).filter(Boolean).map(folder => appendPath(quotePosixArgument(folder))),
    `if ! command -v msr >/dev/null 2>&1 && [ -n "\${HOME-}" ]; then ${appendPath('"$HOME"')}; fi`,
  ].join('\n') + '\n';
}
