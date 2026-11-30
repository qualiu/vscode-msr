# AI Agent Usage Guide

Use the help shipped with the binary that will run the command. Do not infer standalone tool features from the installed extension version, or assume a local binary is also used in a Remote SSH terminal.

## Start with one topic

```sh
msr --version
nin --version
msr -h brief
nin -h brief
```

Run `-h topics` to discover available topics and `-h git,files` (msr) or `-h compare,project` (nin) to read related ones together. If topic help is unavailable, use bare `-h` and use only options the binary advertises. Avoid loading `-h all` unless searching for an option across topics.

| Task | Start with |
| --- | --- |
| Find and read relevant code | `msr -h search,limits` |
| Select Git paths or PR scope | `msr -h git,files` |
| Search time windows or compute percentiles | `msr -h logs,time,stats` |
| Preview an edit | `msr -h transform,file-edit` |
| Compare IDs or summarize frequencies | `nin -h compare,project` or `nin -h distribution` |
| Explain unexpected results | `msr -h pitfalls,debug` or `nin -h pitfalls,debug` |
| Build a machine consumer | Each tool's `-h output,reports,jsonl,exit` |

## Hard Guardrails (Read First)

- **Choose scope on purpose.** Use `msr --repos` for Git-selected worktree content, `msr -rp` for filesystem traversal, and `msr -p` for explicitly named files. `--repos` does not fall back to filesystem search outside Git. Read `msr -h git` before using it as a changed-file or tracked-only query.
- **Retain source locations.** Use native file grouping for compact review. Do not add `-P` to content search merely to hide duplicate paths: it removes line locators. Use `-P` only for intentional payload-only export.
- **Separate display from coverage.** `-H 20` samples displayed rows, not their scan; `-H 1 -J` can stop early and is for positive examples, not exhaustive counts. For known lines in a file, use `-L FIRST -N LAST` rather than rereading the whole file.
- **Do not treat process status as a count, or zero as proof of absence.** Positive status normally means results, and large counts can wrap. Verify the final structured report and the input scope before asserting absence; see [Exact Counts and Completeness](msr-nin-shared-reference.md#safe-patterns-for-all-platforms).

## Locate, Then Read

```sh
# Git-scoped search with one path heading and original row numbers.
msr --repos . --git-ls-args '--no-others -- src' -x 'TargetSymbol' -H 20 -IC

# Read the relevant inclusive range in a file reported by the search.
msr -p src/processor.py -L 30 -N 48 --group-by file --report brief -IC
```

If the installed tool lacks grouping, keep the normal per-row path and line prefix. If you have evidence in one explicitly named file, skip the repo-wide scan entirely. For interactive aliases and their scope, see the [Alias Agent Reference](vscode-msr-ai-agent-reference.md).

## Preview, Apply, Verify

Use a search to find the affected files, then use an explicit reviewed write scope. First run the preview; add `-RK` only if writing is authorized and after reviewing the complete changes and encoding behavior. Repeat the old-symbol search and inspect the resulting diff.

```sh
msr -p src/processor.py -t '\bOldSymbol\b' -o 'NewSymbol' -j -IC
# After confirming the preview, rerun with -RK to write and keep a backup.
```

Never silently add `--force` after an encoding guard. See [Encoding Support](msr-nin-shared-reference.md#encoding-support).

## Count Without Polluting the Pipeline

For one exception key per matching log row, use `nin` directly:

```sh
nin --first events.log --latter nul --regex-first '(\w+Exception)' -p -d -Z --sum -H 20 --report brief -C
```

When `msr` must select or transform rows first, pipe only the intended data. This example replaces the **whole** matching row with capture group 1; replacing just the match would leave surrounding text in the key.

```sh
msr -p events.log -t '^.*?\b(\w+Exception)\b.*$' -o '\1' -PIC --row-snippet none |
  nin --first stdin --latter nul -p -d --sum -H 20 --report brief -C
```

Check both stages before reporting zero or completeness. Normal positive result statuses can trip shell `errexit` or `pipefail`; status mapping is not a coverage check. For lossless records, use the tool's JSONL or pure data mode, not the human display.

## References

- [msr Agent Reference](msr-ai-agent-reference.md) — Git inventory, compact search, and machine receipts.
- [nin Agent Reference](nin-ai-agent-reference.md) — keyed set logic, data streams, and Pareto output.
- [Shared Reference](msr-nin-shared-reference.md) — shell, encoding, exit, and option differences.
- [Quick Start](quick-start.md) — installation and interactive examples.
