# msr Reference for AI Agents

Use the installed binary as the option reference: `msr -h brief` for the short entry point, `msr -h topics` for the index, and bare `msr -h` for the full option list. Check `msr --version` in the execution environment before using newer features. Recipes below use topic-capable builds; fall back to the installed help and [User Guide](msr-user-guide.md) for older versions.

## Topic Map

| Need | Help |
| --- | --- |
| Exact rows, context, multiple patterns, or encoded input | `msr -h search,limits,patterns,encoding` |
| Paths, NUL lists, or directory inventory | `msr -h files,dirs` |
| Tracked, modified, staged, branch, or patch scope | `msr -h git` |
| Timestamped logs and multi-line sections | `msr -h logs,time,blocks,multiline` |
| Convert a `grep`, `rg`, or PowerShell operation | `msr -h replace-tools` |
| Preview, write, or execute | `msr -h transform,file-edit,execute` |
| Explain false zero, shell quoting, or inherited defaults | `msr -h pitfalls,debug,shells,presets` |

## Git Scope

```sh
msr --repos . -x 'TargetSymbol' -H 20 -IC
msr --repos . --git-ls-args '--no-others -- src' -x 'TargetSymbol' -H 20 -IC
msr --repos . --git-ls-args '--no-others -- src' -l --print-nul -C
```

The first command searches tracked and untracked non-ignored candidates by default. The second selects only tracked paths under `src`, but searches **current worktree content**, not index blobs or changed rows. The third is a candidate inventory: it can include deleted tracked paths and Git directory placeholders. An opener must check for an existing regular file on the target, reject a final symlink if regular-file semantics are required, and handle open-time failures. `--print-nul` keeps newline-containing paths unambiguous. Diagnostics and the report do not belong in the path stream.

For branch review, use `msr -h git` for the NUL-delimited `git diff ... --name-only -z` recipe, or the patch recipe if only changed lines matter. Keep the Git process and reader on the same path base; check producer errors independently. For a plain directory, use `-rp`, not `--repos`.

## Compact Read and Exact Output

- Human evidence: `--group-by file --report brief -IC` retains original row numbers under one heading per file. `--repos` already groups by default on builds that document it. `--row-snippet default` crops **display** of long matching rows; it does not filter source rows.
- Text pipes: `-PIC` selects text without locations or color and routes the report away from stdout on current builds. Use `--row-snippet none` for full payloads. For path records, prefer NUL over parsing display rows.
- Defaults: `msr -h presets,env` explains presentation-only `MSR_DEFAULT_ARGS`. Use `--ignore-env all` for a reproducible machine command and `--verbose=resolved` to diagnose effective options. This does not isolate Git's configuration or environment.

## Machine Receipts

```sh
msr --ignore-env all -p src/processor.py -x 'TargetSymbol' --output-format jsonl -C
```

Read `msr -h jsonl,reports,limits,exit` for your build. A consumer must require a final `summary` with `scanComplete=true` and `hadErrors=false`, and check whether display limits or the output budget hid records it needs. `matchedRows` and `matchedOccurrences` are different; use the field matching the question. `--report json` is a text-mode summary, not an event stream.

For multi-target Git calls also verify **target coverage**, not just the scan flags. Use the build's documented coverage fields if available. On builds without them, validate each explicit target as a worktree path (use its parent for a file), inspect stderr for skipped roots, and do not treat a skipped root as an empty repo. Some builds report a non-Git target as an empty, complete scan with status 0. For a reliably attributable fallback, run per validated root and retain its diagnostics and receipt.

## Sorting and Statistics

Use `msr -h stats` for captured numeric values, sorting, and percentiles. Use `nin -h distribution` for frequencies and Pareto analysis of text keys; these are different calculations.

See the [AI Agent Usage Guide](ai-agent-usage-guide.md) for the locate/read and preview/edit workflows, or the [Alias Agent Reference](vscode-msr-ai-agent-reference.md) for extension-specific behavior.
