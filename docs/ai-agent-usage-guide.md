# AI Agent Usage Guide

Practical playbook for **AI agents** using msr, nin, and vscode-msr aliases.

This document focuses on **execution strategy** (what to run, in what order, and why), not full parameter dictionaries.

> Parameter schemas:
> - [msr AI Agent Reference](msr-ai-agent-reference.md)
> - [nin AI Agent Reference](nin-ai-agent-reference.md)
> - [vscode-msr AI Agent Reference](vscode-msr-ai-agent-reference.md)
>
> Human scenario catalog:
> - [Practical Use Cases and Tool Comparisons](use-cases-and-comparisons.md)

---

## Table of Contents

- [AI Agent Usage Guide](#ai-agent-usage-guide)
  - [Table of Contents](#table-of-contents)
  - [Scope and Output](#scope-and-output)
  - [Hard Guardrails (Read First)](#hard-guardrails-read-first)
  - [Minimal Decision Tree](#minimal-decision-tree)
  - [Safe File Modification Workflow](#safe-file-modification-workflow)
  - [Token Budget Patterns](#token-budget-patterns)
  - [Reusable Agent Recipes](#reusable-agent-recipes)
  - [Return Value and Cross-Platform Safety](#return-value-and-cross-platform-safety)
  - [Reference Map (Single Source of Truth)](#reference-map-single-source-of-truth)

---

## Scope and Output

This guide is optimized for agent tasks:

- reduce token consumption
- avoid risky edits
- keep outputs script-friendly
- compose msr + nin + aliases into repeatable workflows

It intentionally avoids duplicating long option tables already maintained in reference docs.

---

## Hard Guardrails (Read First)

These rules prevent the most common agent mistakes:

1. **`-P` strips location info**
   In msr, `-P` (`--no-path-line`) removes location prefix (`file:row:` or `file:row:col:`).
   Use `-P` only when location info is not needed (pipe extraction / text-only output).
   Prefer:
   - `-C` when location is needed
   - `-PC` when pure text is needed

2. **Keep source rows without repeating file paths**
   For an installed `msr` whose `--help output` documents grouping, use native grouped output:

   ```sh
   msr -rp src -x 'TargetSymbol' --group-by file --report brief -H 20 -C
   msr --repos . -x 'TargetSymbol' -H 20 -C
   ```

   Grouped output prints a path heading followed by original `ROW: TEXT` locators. Current `--repos` defaults to this layout; check `--help git` for its candidate rules. Do not add `-P` or strip prefixes in a pipe to get this layout. If grouping is unavailable, keep the tool's normal per-row path and line prefix.

3. **`-I` has different meanings in msr and nin**
   - msr `-I` = suppress extra info (`--no-extra`); current `msr` also routes its report to stderr.
   - nin `-I` = route summary to stdout (`--info-normal-out`)  
   Never assume cross-tool semantic equivalence for short flags. See [Parameter Semantic Differences](msr-nin-shared-reference.md#parameter-semantic-differences).

4. **Keep summary by default; avoid unnecessary `-M` / `-A`**
   Report routing depends on tool and flags. Check `--help output`; for current `msr`, `-PIC` keeps report and result on separate streams. For machine evidence, use structured output when advertised rather than parsing the human layout.

5. **Cross-platform count safety: use `--exit` when thresholds matter**
   On non-Windows shells, large counts can be truncated.
   Use `--exit gt255-to-255` (or `gt127-to-127` for MinGW) for stable threshold gates.

6. **Check write behavior before replacing encoded text**
   Do not add `--force` by default. See [Encoding Support](msr-nin-shared-reference.md#encoding-support).

7. **Always bound output when exploring unknown scope**
   Start with `-H N` (and `-J` for early global stop when applicable).

---

## Minimal Decision Tree

1. **Scope selection**
   - Git candidates: `msr --repos` when supported, otherwise `gfind-*`; use the installed tool's tracked-only option if required by the task.
   - Filesystem scope regardless of Git rules: `msr -rp` or `find-*`.
   - sibling repos: `rgfind-*`

2. **Intent selection**
   - content search: `*-{ext} -t ...` / `-x ...`
   - definition/reference: prefer `-ref` + disambiguation (`-x class`, `-x function`) when `-def` is unstable

3. **Output mode**
   - with location for navigation (`file:row:` or `file:row:col:`): `-C`
   - pure text for pipes: `-PC`

4. **Risk mode**
   - read-only exploration first
   - replace only after preview and scope verification

Alias runtime discovery: [vscode-msr AI Agent Reference](vscode-msr-ai-agent-reference.md).

---

## Safe File Modification Workflow

Use the same 3-step pipeline for all replacements.

### Step 1: Scope verification

```bash
# Use gfind-{ext} when language is known (most cases); use gfind-small only for unknown/mixed file types
gfind-cs -t "\bOldSymbol\b" -l -PC
gfind-cs -t "\bOldSymbol\b" -H 30 -C
```

### Step 2: Preview changes

```bash
gfind-cs -t "\bOldSymbol\b" -o "NewSymbol" -j -C
```

### Step 3: Apply with safety

```bash
gfind-cs -t "\bOldSymbol\b" -o "NewSymbol" -RK
```

Then verify residual hits:

```bash
gfind-cs -t "\bOldSymbol\b" -H 1 -J
```

For block-scoped replacement (INI/XML/YAML fragments), use `-b/-Q` patterns from [msr User Guide](msr-user-guide.md#block-matching-multi-line).

---

## Token Budget Patterns

### 1) Existence gate vs count mode

```bash
# existence
msr -p file.py -t "\bTargetSymbol\b" -H 1 -J

# count mode (no matched line output)
msr -p file.py -t "\bTargetSymbol\b" -H 0
```

### 2) Locate first, read second

```bash
gfind-py -t "class\s+TargetProcessor\b" -l -PC
msr -p src/target/processor.py -t "class\s+TargetProcessor\b" -U 2 -D 25 -C
```

### 3) Noise control

```bash
# Crop long displayed rows without excluding matches from long source lines (current msr)
msr --repos . -f '[.]py$' -t '\bTargetSymbol\b' --row-snippet default -H 40 -C
```

### 4) Keep outputs parse-friendly

- navigation output: `-C`
- pure extraction output: `-PC`
- avoid unnecessary decorative verbosity

---

## Reusable Agent Recipes

### A) Search → distribution

```bash
msr -rp logs/ -f "\.log$" -t "(\w+Exception)" -PC | nin nul "(\w+Exception)" -pd --sum -H 20
```

### B) PR incremental checks

```bash
git diff --name-only HEAD~1 | msr -t "\.(cs|java|ts|py)$" -PC > /tmp/scope.txt
msr -w /tmp/scope.txt -t "\S\s+$" --no-check -l
msr -w /tmp/scope.txt -t "\bdeprecatedApi\b" --no-check -H 1 -J
```

### C) Time-window log drill-down

```bash
msr -rp services/ -f "\.log$" -F "(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})" -B "2024-01-15 10:00:00" -E "2024-01-15 10:30:00"
```

### D) Structured config surgery

```bash
msr -p config.ini -b "^\[production\]" -Q "^\[" -y -t "host\s*=\s*old-host" -o "host = new-host" -RK
```

---

## Return Value and Cross-Platform Safety

Recommended agent usage:

- yes/no gate: `-H 1 -J` (safe cross-platform)
- count mode: `-H 0` (returns count; no matched-line stdout)

Important platform caveat:

- non-Windows shells truncate exit code width
- for large counts, use capped exit strategy or parse summary
- full behavior: [Return Value Cross-Platform Behavior](msr-nin-shared-reference.md#return-value-cross-platform-behavior)

---

## Reference Map (Single Source of Truth)

Use this guide as orchestration layer, and defer details to source docs:

- msr parameters: [msr AI Agent Reference](msr-ai-agent-reference.md)
- nin parameters: [nin AI Agent Reference](nin-ai-agent-reference.md)
- shared semantics (encoding, exit, color, short-flag differences): [msr and nin Shared Reference](msr-nin-shared-reference.md)
- alias runtime rules: [vscode-msr AI Agent Reference](vscode-msr-ai-agent-reference.md)
- human scenario examples: [Practical Use Cases and Tool Comparisons](use-cases-and-comparisons.md)
- quick onboarding: [Quick Start](quick-start.md)