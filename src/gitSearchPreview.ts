import { PreviewTools, quotePosixArgument } from './previewTools';

export const PreviewMsrVariable = 'VSCODE_MSR_PREVIEW_MSR';

const GeneratedCommand = /\bmsr -w "\$MSR_REPO_PATHS_FILE"([^\r\n]*?)[ \t]*;[ \t]*(?:local )?msrExit=\$\?/;
const TailArgs = /[ \t]+(?:"\$\{@\}"|\$\*)[ \t]*$/;
const StaticArgs = /^(?:[ \t]+(?:--xd|--out-index|--sz|--wt|--dsc|-I|-C|-c|-l|(?:--s[12]|-k|-H|-T) [\w.]+|-f "[^"`\r\n]*"))*$/;
const TopProducer = /^(.*?)[ \t]+\|[ \t]+nin nul ("[^"`\r\n]+"[ \t]+-p[ \t]+-d)$/;

export function isGitSearchPreviewAlias(name: string): boolean {
  return /^gfind-(?:file|small|top-(?:(?:source|code)-)?(?:type|folder))$|^gsort-(?:(?:source|code)-)?by-(?:size|time)$/.test(name);
}

export function withGitSearchPreview(name: string, legacy: string, repoRoot: string, tools: PreviewTools, standalone: boolean): string {
  if (!isGitSearchPreviewAlias(name)) {
    return legacy;
  }
  const aliasPrefix = `alias ${name}='`;
  const functionHeader = `function _${name.replace(/-/g, '_')}() {\n`;
  if (!standalone && (!legacy.startsWith(aliasPrefix + functionHeader) || !legacy.endsWith("'"))) {
    return legacy;
  }
  const legacyBody = standalone ? legacy : legacy.slice(aliasPrefix.length, -1);
  const command = GeneratedCommand.exec(legacyBody)?.[1];
  if (!command || !TailArgs.test(command)) {
    return legacy;
  }
  const args = command.replace(TailArgs, '').replace(/\s+--no-check(?=\s|$)/g, '');
  const top = name.startsWith('gfind-top-');
  const sort = name.startsWith('gsort-');
  const pipeline = top ? TopProducer.exec(args) : undefined;
  const options = top ? pipeline?.[1].replace(' -PAC', '') : args;
  if (options === undefined || !StaticArgs.test(options)) {
    return legacy;
  }
  if (top && (!pipeline![1].includes(' -PAC ') || !options.includes(' -l '))) {
    return legacy;
  }
  const root = quotePosixArgument(repoRoot);
  const executable = quotePosixArgument(tools.msr);
  const reducer = quotePosixArgument(tools.nin);
  const native = `${executable} --repos . --git-ls-args "--no-others"`;
  const forwardArgs = top ? '' : `
  depth=default
  query=${sort ? 'true' : 'false'}
  while [ "$#" -gt 0 ]; do
    case "$1" in
      ${sort ? '' : '(-t|-it|-x|-ix|--nt|--nx) [ "$#" -ge 2 ] || exit 1; query=true; shift 2 ;;'}
      (-k) [ "$#" -ge 2 ] || exit 1; depth=custom; shift 2 ;;
      (-f|-d|--nd|--sp|--xp|--pp|--np|--timeout|-H|-T|-U|-D|--s1|--s2|--w1|--w2) [ "$#" -ge 2 ] || exit 1; shift 2 ;;
      (-C|-I|-P|-A|-PAC|-PIC|-J|--out-index|--dsc) shift ;;
      (*) exit 1 ;;
    esac
  done
  "$query" || exit 1
  printf '%s' "$depth"`;
  const nativeCommand = top
    ? `set -o pipefail
    ${native}${pipeline![1]} --exit 'ge0-to-0,lt0-to-1' | ${reducer} nul ${pipeline![2]} "$@"`
    : `if [ "$msrPreviewDepth" = default ]; then set -- -k 4096 "$@"; fi
    ${native}${options} ${sort ? '' : '--group-by file --row-snippet none --skip-binary=false '}--report full --parallel none "$@"`;
  const preview = `${standalone ? '' : 'local msrPreviewDepth\n'}if [ "\${${PreviewMsrVariable}:-}" = ${executable} ] && [ -x ${executable} ]${top ? ` && [ -x ${reducer} ]` : ''} && msrPreviewDepth=$(
  case "\${Git_List_Args:-}" in (*[![:space:]]*) exit 1 ;; esac
  repo=$(git rev-parse --show-toplevel 2>/dev/null) && [ "$repo" = ${root} ] || exit 1${forwardArgs}
); then
  (
    cd -- ${root} || exit $?
    ${nativeCommand}
  )
  ${standalone ? 'exit' : 'return'} $?
fi
`;
  if (standalone) {
    return preview + legacyBody;
  }
  return `alias ${name}=` + quotePosixArgument(functionHeader + preview + legacyBody.slice(functionHeader.length));
}

export function addGitSearchPreviews(aliases: Map<string, string>, repoRoot: string, tools: PreviewTools, standalone: boolean): string[] {
  const overrides: string[] = [];
  for (const [name, legacy] of aliases) {
    const updated = withGitSearchPreview(name, legacy, repoRoot, tools, standalone);
    if (updated !== legacy) {
      aliases.set(name, updated);
      overrides.push(updated);
    }
  }
  return overrides;
}
