# msr and nin Shared Reference

Shared reference for **msr** and **nin** — both tools come from the [same repository](https://github.com/qualiu/msr) and share the same regex engine, environment variables, encoding support, color system, and cross-platform exit code behavior.

> **See also:** [msr User Guide](msr-user-guide.md) | [nin User Guide](nin-user-guide.md) | [msr AI Agent Reference](msr-ai-agent-reference.md) | [nin AI Agent Reference](nin-ai-agent-reference.md) | [AI Agent Usage Guide](ai-agent-usage-guide.md)

---

## Parameter Usage Rules

**All** msr/nin parameters (both short flags and long options) can only be specified **once** per command line. Duplicating any parameter causes an error: `cannot be specified more than once`.

This rule applies not only to direct `msr`/`nin` commands, but also to their wrappers — `gfind-*` / `find-*` aliases and script files — which already have built-in parameters.

**Key rules:**
- `-t` (regex match), `-x` (plain text match), `--nt` (regex exclude), and `--nx` (text exclude) — these 4 can be used **together** in the same command (AND combination filtering), but each can only appear **once**.
- `gfind-*` / `find-*` aliases have built-in parameters (e.g., `-I`, `-f`, `--nd`). Do **not** repeat these when appending extra arguments.
- Common mistakes: using `-PIC` with aliases (already has `-I`) → use `-PC` instead; adding `-f` to `find-py` (already has `-f` built-in) → not allowed.

## Regex Syntax

Both msr and nin use the **same regex engine** — Boost regex (PCRE-compatible with extensions). All regex features behave identically between the two tools.

**Supported features (22/23)**: lookahead/lookbehind, backreferences, named groups `(?<name>...)`, atomic groups, conditional patterns, recursive patterns `(?R)`, Unicode properties `\p{L}`, possessive quantifiers, and more. See [Regex Feature Comparison](tool-comparisons.md#regex-feature-comparison) for detailed comparison with grep/ripgrep.

### Key Considerations

- **Capture group references** in `-o` replacement: prefer `\1`/`\2` (works safely in all shells) over `$1`/`$2` (may conflict with shell variable expansion in PowerShell, bash, and Doskey macros).
- **Named group syntax**: use `(?<name>...)` (PCRE/.NET style), NOT `(?P<name>...)` (Python style). The latter causes an error (exit=-1) in both msr and nin.
- **Single-line mode** (`-S`): treats input as single string; `^`/`$` match start/end of entire content instead of individual lines.

---

## Path Separator Compatibility on Windows

Both `msr` and `nin` accept **both** path separators on Windows input paths:

- Relative paths: `docs/file.md` and `docs\file.md`
- Absolute paths: `C:/repo/docs/file.md` and `C:\repo\docs\file.md`

For `msr`, comma-separated multi-path input in `-p` also supports mixed separators in one command:

```bash
msr -p "C:/repo/docs/a.md,C:\repo\docs\b.md" -t "\bTargetSymbol\b" -l
```

Why this is useful:

- Easier cross-platform script reuse (Windows/Linux/macOS examples look consistent)
- Fewer escaping issues in JSON/regex-heavy command templates
- Less path normalization logic needed in automation and AI-generated commands

---

## PowerShell Pipe Character in Arguments

When calling `.cmd` scripts (including `gfind-*`, `find-*` aliases) from **PowerShell** on Windows, any command-line argument containing `|` can be misinterpreted as a pipe operator by CMD. This affects any `.cmd` file invocation, not just msr/nin.

**Two workarounds:**

```bash
# Method 1: Use --% stop-parsing token (recommended, simpler)
gfind-ts --% -t "\bClassA\b|\bClassB\b" -H 10
gfind-ts --% -t "\bClassA\b" --nt "\bget(X|Y)\b" -H 10
find-cs --% -t "\bTODO\b|\bFIXME\b" -o "RESOLVED" -j

# Method 2: Wrap entire command with cmd /c and escape inner quotes with ""
cmd /c "gfind-ts -t ""ClassA|ClassB"" -H 10"
```

> **Rule**: On Windows PowerShell, if a `gfind-*` / `find-*` command line contains `|` anywhere, prefer adding `--%` immediately after the alias name.
>
> **Note**: This only affects PowerShell calling `.cmd` files. CMD terminals (doskeys), Linux/macOS shells, and bash terminals are not affected in the same default way.

## Return Value Cross-Platform Behavior

Both msr and nin share similar exit code behavior. This section covers **normal return values** (no errors) and **error return values**, with platform differences highlighted.

> **Note**: The return values described below are **default behavior**. They can be modified by `--exit` parameter or `MSR_EXIT` environment variable (see [Exit Code Control](#exit-code-control---exit--msr_exit)).

### Normal Return Values (No Errors)

When no errors occur, both msr and nin return a **count** based on the options used:

| Options | Return Value | Notes |
|---------|--------------|-------|
| `-t` (regex) | Matched line count | Primary search mode |
| `-x` (plain text) | Matched line count | Substring match |
| `-e` (highlight only) | Total line count | `-e` only affects highlighting, not filtering |
| `-l` (list files only) | **File count** | |
| `-l` + `-t`/`-x` | **Matched line count** | Despite showing files, return = line count |
| `-z` + `-t`/`-e` | 0 or 1 | Binary pass/fail in string mode |

> **Note**: `-H N` alone affects display only, not return value. `-H N -J` (jump-out) causes early exit for both msr and nin — return value = N (lines actually output), not total count. For nin, sort flags (`-p`/`-d`/`-a`) force a full read, nullifying `-J`'s early exit (return value = total count). Trailing newline is counted as an empty line.

**Platform Difference — Exit Code Bit Width:**

| Platform | Bit Width | Value Range | Count > 255 |
|----------|-----------|-------------|-------------|
| **Windows** | 32-bit | -2³¹ to 2³¹-1 | Exact value preserved |
| **macOS/Linux** | 8-bit | 0–255 | `count & 0xFF` (wraps) |
| **MinGW bash** | 7-bit | 0–127 | `count & 0x7F` |

⚠️ **macOS/Linux truncation causes false negatives** when `count % 256 == 0` (e.g., 256→0, 512→0).

### Error Return Values

msr and nin have **different** error handling behavior:

| Tool | Error Handling | Notes |
|------|----------------|-------|
| **msr** | "Matches win over errors" | If matches found + errors exist → returns **Count** |
| **nin** | "Errors abort" | Any error → returns **-1** immediately |

**Platform Comparison — Error Return Values:**

| Scenario | msr Windows | msr macOS/Linux | nin Windows | nin macOS/Linux |
|----------|-------------|-----------------|-------------|-----------------|
| Single file error | -1 | 255 | -1 | 255 |
| Multiple errors (N files) | **-N** | 255 | -1 | 255 |
| Partial errors + matches | **Count** ✅ | **Count** ✅ | **-1** | 255 |
| Invalid regex | -1 | 255 | -1 | 255 |

> Windows preserves full negative values (e.g., -2, -3); macOS/Linux truncates all to 255.

**Error Priority Rules:**

| Priority | Condition | msr | nin |
|----------|-----------|-----|-----|
| 1 (highest) | Invalid regex | -1 | -1 |
| 2 | Count > 0 + errors | **Count** (matches win) | **-1** (abort) |
| 3 | Count = 0 + all files error | **-ErrorCount** (Win) / -1 (mac) | -1 |
| 4 | Count = 0 + partial errors | **-1** | -1 |
| 5 | No errors, no matches | 0 | 0 |

### Platform Differences Summary

| Aspect | Windows | macOS/Linux |
|--------|---------|-------------|
| Exit code width | 32-bit (full) | 8-bit (0–255) |
| Count > 255 | Exact value | `count & 0xFF` |
| Error value -1 | **-1** | **255** |
| msr multi-error | **-N** (e.g., -2, -3) | **255** (always) |
| nin error | **-1** | **255** |

### Safe Patterns for All Platforms

| Use Case | Command Pattern | Why Safe |
|----------|----------------|----------|
| Find an example quickly | `-H 1 -J` | Requests early stop; a hit is useful, but a miss alone is not proof of absence |
| Exact count | `--report count` or a structured report | Use the intended metric, not the platform-limited process status |
| Verify absence or coverage | Require a final structured report | Check `scanComplete`, `hadErrors`, and the input or Git target scope |
| Export every result | Also check display/output limits | A complete scan can still hide rows |

### Cross-Platform Compatibility

Apply thresholds to the exact count after verifying coverage. A cap prevents count wrap-around above that cap, but it does not distinguish an error from a positive count, validate inputs, or prove a complete scan.

For builds with structured reports, read the tool's `-h reports,jsonl,exit`. `--report json` changes the text-mode summary; `--output-format jsonl` emits typed events with a final summary. Do not mix the two. A missing final report is not an empty result. For older builds, check both streams and keep the summary when an exact count is needed.

For current text output, result rows go to stdout. The msr report also defaults to stdout and `-I` moves it to stderr; the nin report defaults to stderr and `-I` moves it to stdout. Verify `-h output` for the installed version. Neither a positive nor a zero status alone establishes success, failure, or completeness.

### Exit Code Control (`--exit` / `MSR_EXIT`)

Use the `--exit` parameter or `MSR_EXIT` environment variable for cross-platform compatibility:

| Pattern | Description | Use Case |
|---------|-------------|----------|
| `gt255-to-255` | Cap return > 255 to 255 | Cygwin/Linux/macOS shell |
| `gt127-to-127` | Cap return > 127 to 127 | MinGW on Windows |
| `gt0-to-0,le0-to-1` | Invert to traditional style | If used to 0=found pattern |

> **Priority**: Command-line `--exit` parameter overrides `MSR_EXIT` environment variable. This allows setting a global default while overriding for specific commands.

Set an exit mapping on the command that needs it instead of changing the agent's exit semantics globally. For reproducible machine commands on topic-capable builds, use `--ignore-env all` and specify the desired report or output format.

---

## Encoding Support

Use Unicode text directly in search and capture arguments. Input-file decoding, shell quoting, and terminal display are separate concerns. Check `msr --help encoding` or `nin --help encoding` for the installed binary's capabilities; older builds may lack the decoder options below.

- **Default (`auto`)**: decode supported BOM text and valid UTF-8. Invalid no-BOM text is searched as raw bytes; the default does not guess legacy encodings.
- **Known legacy encoding**: pass a named decoder. Use `detect` only for exploratory reads of an unknown encoding, or `strict` for an explicit UTF-8/BOM check. Check the encoding report when coverage matters.
- **Writing files**: on decoder-aware `msr`, clean decoded replacements preserve the resolved encoding and BOM. Do not write repaired or heuristically detected input; `--force` cannot override those safeguards. Older builds can instead transcode non-UTF-8 BOM files on a forced write. Verify the installed `--help file-edit` and review a non-writing preview first.

```sh
msr -p utf8.txt -x '测试' -C
msr -p legacy.txt --encoding gb18030 -x '测试' -C
nin --first utf8.txt --latter baseline.txt --encoding utf-8 -C
```

---

## Environment Variables

Both msr and nin use the same `MSR_*` environment variables to preset default parameter values. Set them **temporarily** (per script/session), not globally — global presets can cause unexpected behavior on other machines.

### Shared Variables (msr and nin)

| Variable | Maps To | Description |
|----------|---------|-------------|
| `MSR_NO_COLOR` | `-C, --no-color` | Disable color output |
| `MSR_COLORS` | `--colors` | Set color groups (e.g., `"Green,t=Red+Blue_Yellow"`) |
| `MSR_NOT_WARN_BOM` | `--not-warn-bom` | Suppress BOM encoding warnings |
| `MSR_SKIP_LAST_EMPTY` | `-Z, --skip-last-empty` | Skip last empty line |
| `MSR_KEEP_COLOR` | `--keep-color` | Keep color in pipe/file output (Windows) |
| `MSR_UNIX_SLASH` | `--unix-slash` | Output forward slash `\` → `/` on Windows |
| `MSR_EXIT` | `--exit` | Exit code control (e.g., `"gt255-to-255"` for Linux/macOS) |

### msr-only Variables

| Variable | Maps To | Description |
|----------|---------|-------------|
| `MSR_OUT_FULL_PATH` | `-W, --out-full-path` | Output absolute paths |
| `MSR_OUT_INDEX` | `--out-index` | Output column/line index |

### Usage Examples

```bash
# Suppress BOM warnings and disable color for all msr/nin commands in a script
export MSR_NOT_WARN_BOM=1
export MSR_NO_COLOR=1

# Force forward slash on Windows
export MSR_UNIX_SLASH=1

# Cap exit codes for Linux/macOS shell safety
export MSR_EXIT="gt255-to-255"
```

> **Note**: Setting global MSR_XXX environment variables is not recommended as it may cause issues on other machines. Set them temporarily in scripts or command lines.

---

## Parameter Semantic Differences

While msr and nin share the same regex engine and many parameters, a few single-character flags have **different meanings** between the two tools:

| Flag | msr Meaning | nin Meaning | Impact |
|------|-------------|-------------|--------|
| `-P` | `--no-path-line` — hide file path and line number prefix | `--no-percent` — hide percentage numbers | Different output fields hidden |
| `-I` | `--no-extra` — suppress extra info/warnings (keeps summary on stderr) | `--info-normal-out` — redirect summary from stderr to **stdout** | **Opposite direction**: msr suppresses, nin redirects |
| `-A` | `--no-any-info` — suppress ALL info including summary | `--no-any-info` — suppress ALL info including summary | Same meaning ✅ |
| `-M` | `--no-summary` — suppress summary only | `--no-summary` — suppress summary only | Same meaning ✅ |
| `-C` | `--no-color` — disable color output | `--no-color` — disable color output | Same meaning ✅ |
| `-a` | `--out-all` — output all lines including non-matches | `--ascending` — ascending sort | Completely different ⚠️ |
| `-w` | `--read-paths` — read file list from a text file | `--out-whole-line` — output whole line instead of key | Completely different ⚠️ |
| `-n` | `--sort-as-number` — numeric sort | `--out-not-captured` — also output non-matching lines | Completely different ⚠️ |
| `-m` | `--show-count` — prefix match count to each line | `--intersection` — intersection set mode | Completely different ⚠️ |

> ⚠️ **Critical for piping msr → nin**: When piping msr output to nin, use `-PIC` on msr (not `-PAC`) to keep summary on stderr for diagnostics. For aliases (which already include `-I`), use `-PC` instead.
>
> ⚠️ **`-PAC` means different things**: msr `-PAC` = no path, no info, no color; nin `-PAC` = no percent, no info, no color. Both produce "clean output" but strip different fields.

---

## Color Customization

Both msr and nin support color customization using `--colors` or environment variable `MSR_COLORS`:

**Color syntax:**

```
--colors "TARGET=FORE+BACK_FORE2, TARGET2=COLOR"
```

| Target | Description | msr | nin |
|--------|-------------|-----|-----|
| (none) | No target prefix — sets default color for **all** text groups (`t`/`x`/`e`) at once | ✅ | ✅ |
| `t` | `-t` regex match | ✅ | ✅ |
| `x` | `-x` plain text match | ✅ | ✅ |
| `e` | `-e` extra highlight | ✅ | ✅ |
| `d` | Directory component of file paths | ✅ | ❌ |
| `f` | Filename component of file paths | ✅ | ❌ |
| `p` | Full path — shorthand that sets **both** `d` and `f` together | ✅ | ❌ |
| `m` | Summary color when results **found** (matched) | ✅ | ✅ |
| `u` | Summary color when **no results** (unmatched) | ✅ | ✅ |

**Available colors** (case-insensitive):
- `Black`, `Red`, `Green`, `Yellow`, `Blue`, `Magenta`, `Cyan`, `White`, `None`
- `None` removes color for a specific group (output without any color)

**Color format (all verified by test):**
- Single color: `Red` — foreground only
- Foreground + Background: `Red_Blue` — red text on blue background (verified: `91;44m`)
- Alternating: `Red+Green+Yellow` — colors assigned per **capture group** (requires capture groups)

**Alternating colors require capture groups:**

| Pattern Type | Example | Color Behavior |
|--------------|---------|----------------|
| No capture groups | `-t "\w+"` | Only first color used, no alternation |
| Parallel groups | `-t "(\w)(\w)(\w)"` | Group 1→Color 1, Group 2→Color 2, etc. |
| Nested groups | `-t "((\w)(\w))"` | Inner groups override outer at overlapping positions |
| With fg+bg | `Red_Yellow+Green_Blue` | Each color in alternation can include foreground+background |

**Platform-specific default colors (differ between Windows and Linux):**

| Group | Windows Default | Linux Default |
|-------|----------------|---------------|
| `-x` (plain text) | `Yellow` | `Yellow` |
| `-t` (regex groups) | `Red_Black + White_Red + Red_Yellow + White_Magenta` | `Red_Black + Yellow_Red + White_Magenta + Cyan_Red` |
| `-e` (extra) | `Green_Black + White_Blue + Black_Cyan + Magenta_Black + Black_White + Yellow_Black` | `Green_Black + White_Blue + Yellow_Blue + Magenta_Black + Black_White + Yellow_Black` |

> Regex `-t` and `-e` use **color arrays** — each captured group gets a different color in the alternation list.

```bash
# No target prefix: set all text groups (t/x/e) to Green
msr -rp . -f "\.cs$" -t "\berror\b" -e "\d+" -x "warn" --colors "Green"

# Basic: color -t matches in red (verified: 91m)
msr -rp . -f "\.cs$" -t "\berror\b" --colors "t=Red"

# Foreground + background: red text on yellow background (verified: 91;43m)
msr -p file.txt -t "\berror\b" -e "\d+" --colors "t=Red_Yellow,e=Green"

# Parallel capture groups — each group gets one color (verified)
msr -z "abcd" -t "(\w)(\w)(\w)(\w)" --colors "t=Red+Green+Yellow+Blue"
# Result: a=Green(92), b=Yellow(93), c=Blue(94), d=Red(91)

# Nested capture groups — inner groups take precedence (verified)
msr -z "abcd" -t "((\w)(\w))" --colors "t=Red+Green+Yellow+Blue"
# Result: a=Yellow(93), b=Blue(94), c=Yellow(93), d=Blue(94)

# Alternating with foreground+background (verified)
msr -z "ab cd" -t "(\w)(\w)" --colors "t=Red_Yellow+Green_Blue"
# Group 1: Green(92) on Blue(44); Group 2: Red(91) on Yellow(43)

# Color paths: d=directory, f=filename (verified)
msr -rp . -f "\.log$" -t "\bERROR\b" --colors "d=Cyan,f=Yellow,m=Green"
# Directory=Cyan(96), Filename=Bold Yellow(1;93), Summary=Green

# p= sets both d and f together
msr -rp . -f "\.log$" -l --colors "p=Green_Blue"
# Entire path colored with Green foreground on Blue background

# Remove color for specific groups with None
msr -rp . -f "\.log$" -t "\bERROR\b" --colors "t=None"
# -t matches output without color; other groups keep defaults

# Remove summary color
msr -rp . -f "\.log$" -t "\bERROR\b" --colors "m=None,u=None"

# Environment variable (persistent)
export MSR_COLORS="t=Red,e=Green,d=Cyan"
msr -rp . -f "\.log$" -t "\berror\b" -e "\d+"
```

> **Note**: Targets marked ❌ for nin are msr-only — nin does not search files, so path-related color targets (`d`/`f`/`p`) don't apply.

### Platform-Dependent Color Behavior

**Platform-dependent color behavior (critical for scripts):**

Both msr and nin handle ANSI color codes **differently** on Windows vs Unix-like systems:

| Platform | Terminal Display | Pipe/Redirect to File |
|----------|------------------|----------------------|
| **Windows (CMD/PowerShell/MinGW)** | Colors visible ✅ | Colors **stripped** (no ANSI codes in output) |
| **Linux/macOS/Cygwin** | Colors visible ✅ | Colors **preserved** (ANSI codes in output) |

**Windows-specific behavior (verified by test):**

```powershell
# On Windows: terminal shows colors, but file has NO ANSI codes
msr -z "test" -t "\btest\b" > output.txt
# File content: plain text, no escape sequences

# With --keep-color: file CONTAINS ANSI codes (0x1B sequences)
msr -z "test" -t "\btest\b" --keep-color > output.txt
# File content: includes \x1B[95;40m...\x1B[0m color codes
```

**Why this matters for scripts:**
- **On Windows**: Safe to pipe without `-C` — colors automatically stripped
- **On Linux/macOS/Cygwin**: Must add `-C` (or `-PIC` if path not needed) to prevent ANSI codes from corrupting downstream parsing

**Cross-platform solutions:**

```bash
# Option 1: Always use -PIC (safe on all platforms, keeps summary)
msr -rp . -f "\.log$" -t "\berror\b" -PIC | other-tool

# Option 2: Force colors everywhere with --keep-color or environment variable
export MSR_KEEP_COLOR=1
msr -rp . -t "\berror\b" > colored-output.txt  # Has ANSI codes on ALL platforms
```

**Option and environment variable priority (all verified by test):**

| Scenario | Result | Notes |
|----------|--------|-------|
| Default (no flags, no env vars) | Platform-dependent | Windows strips colors; Linux/Cygwin preserves |
| `--keep-color` | Colors preserved ✅ | ANSI codes in output |
| `MSR_KEEP_COLOR=1` | Colors preserved ✅ | Same as `--keep-color` |
| `-C` | Colors disabled ❌ | No ANSI codes |
| `MSR_NO_COLOR=1` | Colors disabled ❌ | Same as `-C` |
| `MSR_KEEP_COLOR=1` + `-C` | **Colors disabled** ❌ | `-C` overrides env var |
| `MSR_NO_COLOR=1` + `--keep-color` | **Colors disabled** ❌ | `MSR_NO_COLOR` wins |

> **Priority rule:** `-C` and `MSR_NO_COLOR=1` **always win** over `--keep-color` and `MSR_KEEP_COLOR=1`.

**Color-related options summary:**
- `-C` / `--no-color` — disable all colors (highest priority, always safe)
- `--keep-color` — force ANSI codes in pipe/redirect (needed on Windows to preserve colors)
- `MSR_KEEP_COLOR=1` — environment variable for persistent `--keep-color`
- `MSR_NO_COLOR=1` — environment variable for persistent `-C` (highest priority)

---

## Further Resources

**Related documentation in this project:**

- [msr User Guide](msr-user-guide.md) — core msr usage guide
- [nin User Guide](nin-user-guide.md) — core nin usage guide
- [msr AI Agent Reference](msr-ai-agent-reference.md) — msr parameter reference for AI agents
- [nin AI Agent Reference](nin-ai-agent-reference.md) — nin parameter reference for AI agents
- [Use Cases and Comparisons](use-cases-and-comparisons.md) — practical use cases and tool comparisons
