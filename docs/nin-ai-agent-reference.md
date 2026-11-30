# nin Reference for AI Agents

Use `nin -h brief` for the short entry point, `nin -h topics` for the index, and bare `nin -h` for the full option list. Check `nin --version` where the command will run. The recipes use topic-capable builds; use the installed help and [User Guide](nin-user-guide.md) for older versions.

## Topic Map

| Need | Help |
| --- | --- |
| Added, removed, unchanged, or two-way drift | `nin -h compare,recipes` |
| Stable deduplication | `nin -h dedup` |
| Frequency, percentage, or Pareto output | `nin -h distribution` |
| Match a key, return the original record | `nin -h project,regex` |
| Diagnose empty inputs, inherited options, or argument binding | `nin -h pitfalls,debug,presets,shells` |
| Parse lossless records or report exact counts | `nin -h jsonl,reports,limits,exit` |

## Compare Records by Key

`FIRST − LATTER` is the default; `-m` selects the intersection. For two-way drift, compute both differences. Capture group 1 is the key; `-w` emits the original FIRST record instead of only its captured key.

```sh
# New keys in a TSV file compared with an id=... baseline; emit the original TSV rows.
nin --first current.tsv --latter baseline.txt --regex-first '^([^\t]+)' --regex-latter '^id=(\S+)$' -w -Z -PAC

# Missing baseline keys, with FIRST and LATTER reversed.
nin --first baseline.txt --latter current.tsv --regex-first '^id=(\S+)$' --regex-latter '^([^\t]+)' -Z -PAC
```

Named sources make the direction and stdin binding explicit. Only one side can use `stdin`; use `nul` for an intentional empty source. `-Z` suppresses the terminal empty record added for LF-terminated file input. With stdin it can drop a real blank record; use it only if that is intended.

## Frequency and Exact Counts

```sh
nin --ignore-env all --first events.log --latter nul --regex-first '(\w+Exception)' -p -d -Z --output-format jsonl -C
```

Use the integer `count` and `frequencyTotal` on frequency rows. With `--sum`, cumulative totals describe the full post-threshold order, not just displayed rows. See `nin -h distribution,jsonl` for denominator and payload contracts.

Read the final `summary` and check `scanComplete`, `hadErrors`, and `hiddenRows` as appropriate. For the logical result count use `rawReturnValue`, or `--report count` in text mode; the shell status can wrap. In capture mode, `-n` may pass through uncaptured rows even when the logical count is zero or `-H 0` is in effect. Do not infer the result count from emitted lines or the process status.

## Text Pipes and Defaults

- For exact text rows use `-PAC`; omit it when you need frequency counts or the report. `-I` moves the summary **onto** stdout for nin; it is not msr's `-I`. Keep it out of result-only pipes.
- For human inspection, `--report brief -C` keeps the summary on stderr. Read `nin -h presets,env` before configuring `NIN_DEFAULT_ARGS`; keep filters and exit mapping per command. Use `--ignore-env all` when a machine contract must not inherit presentation defaults.
- JSONL is a different output mode: omit text-only flags such as `-PAC`, `-I`, and `--report`. For numeric percentiles instead of key frequencies, use [msr Sorting and Statistics](msr-ai-agent-reference.md#sorting-and-statistics).

For composing with `msr`, see the [AI Agent Usage Guide](ai-agent-usage-guide.md#count-without-polluting-the-pipeline). For detailed cross-platform behavior, see the [Shared Reference](msr-nin-shared-reference.md).
