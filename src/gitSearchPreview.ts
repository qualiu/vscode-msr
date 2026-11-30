import { quotePosixArgument } from './previewTools';

export const PreviewMsrVariable = 'VSCODE_MSR_PREVIEW_MSR';

const GeneratedSearch = /\bmsr -w "\$MSR_REPO_PATHS_FILE"((?:[ \t]+(?:--no-check|--xd|--out-index))*)[ \t]+"\$\{@\}"[ \t]*;[ \t]*(?:local )?msrExit=\$\?/;

export function withGitSearchPreview(legacy: string, repoRoot: string, msr: string, standalone: boolean): string {
  const alias = /^alias gfind-file='([\s\S]*)'$/.exec(legacy);
  const legacyBody = standalone ? legacy : alias?.[1];
  if (!legacyBody) {
    return legacy;
  }
  const oldSearch = GeneratedSearch.exec(legacyBody);
  const inlineBodyStart = /^function _gfind_file\(\) \{\r?\n/.exec(legacyBody);
  if (!oldSearch || (!standalone && !inlineBodyStart)) {
    return legacy;
  }
  const root = quotePosixArgument(repoRoot);
  const executable = quotePosixArgument(msr);
  const extraArgs = oldSearch[1].replace(/\s+--no-check(?=\s|$)/g, '');
  const preview = `if [ "\${${PreviewMsrVariable}:-}" = ${executable} ] && [ -x ${executable} ] && (
  case "\${Git_List_Args:-}" in *[![:space:]]*) exit 1 ;; esac
  repo=$(git rev-parse --show-toplevel 2>/dev/null) && [ "$repo" = ${root} ] || exit 1
  query=false
  while [ "$#" -gt 0 ]; do
    case "$1" in
      -t|-it|-x|-ix) [ "$#" -ge 2 ] || exit 1; query=true; shift 2 ;;
      -f|--pp|--np|--timeout) [ "$#" -ge 2 ] || exit 1; shift 2 ;;
      -C|-I|-P|-A|-PAC|-PIC|--out-index) shift ;;
      *) exit 1 ;;
    esac
  done
  "$query"
); then
  (cd -- ${root} && ${executable} --repos . --git-ls-args "--no-others" -P -k 4096 --group-by none --report full --row-snippet none --skip-binary=false --parallel none${extraArgs} "$@")
  ${standalone ? 'exit' : 'return'} $?
fi
`;
  if (standalone) {
    return preview + legacyBody;
  }
  const start = inlineBodyStart![0];
  return 'alias gfind-file=' + quotePosixArgument(start + preview + legacyBody.slice(start.length));
}
