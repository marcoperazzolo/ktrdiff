# CLI reference

The CLI is a Node program (Node 22 or later). `npm run build:cli` bundles it, with the engine, into
one dependency-free file, `packages/cli/dist/ktrdiff.mjs`, that can be copied anywhere and run
without `node_modules`:

```powershell
npm run build:cli
node packages/cli/dist/ktrdiff.mjs a.ktr b.ktr --mode advanced
```

Below, `ktrdiff` stands for `node <path>/ktrdiff.mjs`.

```
ktrdiff <before.ktr> <after.ktr> [options]      # default command = compare
ktrdiff compare <before.ktr> <after.ktr> [options]
ktrdiff directory|dir <before-dir> <after-dir> [options]
ktrdiff inspect <file.ktr>
ktrdiff validate <file.ktr>
ktrdiff fixtures [--dir fixtures] [--known-issues fixtures-known-issues.yml] [--id steps-004]
ktrdiff git <old|rev> <new|rev> [-- path/to/file.ktr|folder] [options]
ktrdiff git-diff <path> <old-file> <old-hex> <old-mode> <new-file> <new-hex> <new-mode> [options]
ktrdiff git-install [--apply-repo]
```

`.kjb` and `.kdb` documents are accepted wherever `.ktr` is shown. Git is only run as a local
command with argument arrays (never through a shell). `git-diff` is the `GIT_EXTERNAL_DIFF`
driver; `git-install` prints the repository-local configuration, which runs
`node "<absolute path of ktrdiff.mjs>"`, and applies it only with `--apply-repo`.

## Compare options

| Option | Meaning |
|---|---|
| `--mode quick\|advanced\|custom` | presentation mode (default quick) |
| `--format text\|json\|html\|junit` | output format (default text; html for single files only) |
| `--output <file>` | write the report to a file instead of stdout |
| `--report <format>=<file>` | also write the report to a file, in another format; repeatable, folders are created |
| `--config <file>` | explicit `.ktrdiff.yml` (otherwise repo + user config are merged) |
| `--ignore-layout` / `--include-layout` | hide or show layout changes |
| `--[no-]ignore-sql-formatting` | whitespace-only SQL → non-functional (default on) |
| `--[no-]ignore-script-whitespace` | same for scripts (default off) |
| `--show-xml-paths` | include XML paths |
| `--show-raw` | include raw diffs |
| `--fail-on none\|any\|functional\|unknown` | exit 1 when there are such changes; for `any` and `functional` also a file added, removed, renamed or moved in a folder |
| `--pentaho-version <v>` | declare the PDI version of the inputs (e.g. 9.4.0.0-343) |
| `--verbose` | timing/counters on stderr (never document content) |
| `--color auto\|always\|never` | colours in text reports on stdout: added green, removed red, renamed blue, modified yellow, moved cyan, unknown/warnings magenta. `auto` (default) colours only a terminal; a non-empty `NO_COLOR` or `TERM=dumb` disables it; JSON, HTML and `--output` files are never coloured |
| `--version`, `--help` | the usual |

## Exit codes

```
0  comparison completed, no failure condition
1  differences found and --fail-on matched them
2  input, parsing or configuration error (file not found, invalid_xml, bad flag…)
3  unexpected internal error
```

Without `--fail-on`, finding differences is **not** an error. A misspelt `--fail-on` or `--format` is
exit 2 before comparing, so a typo never lets a build pass.

## In a build (Jenkins, GitLab, Azure DevOps…)

One run writes both what people read and what tools read:

```bash
node ktrdiff.mjs git origin/main HEAD --fail-on functional \
  --report json=build/ktrdiff.json --report junit=build/ktrdiff.xml
```

* **stdout** is the readable report, for the build log.
* **junit** has one test case per document: failed when `--fail-on` matches it (its changes are the
  failure text), passed otherwise. Build servers show it without plugins.
* **json** is for scripts. Its shape is [ktrdiff-report.schema.json](ktrdiff-report.schema.json), checked by
  the tests on real reports; within `schemaVersion` 1 keys are only added. What a pipeline usually needs:

```jsonc
{
  "schemaVersion": 1,
  "tool": { "name": "ktrdiff", "version": "…" },
  "gate": { "failOn": "functional", "failed": true, "exitCode": 1 },
  "scope": "directory",                       // absent when two files were compared
  "summary": { "added": 1, "modified": 5, … }, // files by status; for two files, changes by classification
  "files": [ { "afterPath": "etl/customers.ktr", "status": "modified", "comparison": { "changes": [ … ] } } ]
}
```

* With an input error (exit 2) json and junit are written too, with the message: a report left by
  the previous build is never read as a new one.

`git <old> <new>` compares every Pentaho document of two revisions below the current folder, without
checking anything out; `-- etl` limits it to a folder. Two folders on disk work the same way with
`ktrdiff dir`. A Jenkins stage:

```groovy
stage('Pentaho changes') {
  steps {
    sh '''node ktrdiff.mjs git "$GIT_PREVIOUS_SUCCESSFUL_COMMIT" HEAD --fail-on unknown \
            --report json=build/ktrdiff.json --report junit=build/ktrdiff.xml'''
  }
  post { always { junit 'build/ktrdiff.xml'; archiveArtifacts 'build/ktrdiff.json' } }
}
```

## Examples

```bash
ktrdiff a.ktr b.ktr --fail-on any
ktrdiff a.ktr b.ktr --mode advanced --show-xml-paths --show-raw
ktrdiff a.ktr b.ktr --format html --output report.html    # offline single-file report
ktrdiff git v1.2.0 HEAD -- etl                            # a folder, between two Git revisions
ktrdiff fixtures --id steps-004                           # one golden fixture
ktrdiff inspect etl/customers.ktr                         # steps, types, adapters, hops, notes
```
