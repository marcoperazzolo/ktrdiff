# Changelog

## 0.5.0

The command line is ready for builds: a pipeline can read the result instead of parsing text.

* **Several reports from one run.** `--report FORMAT=FILE`, as many times as needed, writes
  `json`, `junit`, `html` or `text` files next to the readable report on the screen. Nothing has
  to be compared twice.
* **JUnit reports.** `--format junit` (or `--report junit=FILE`) gives one test case per document:
  Jenkins, GitLab and Azure DevOps show the changed files in their test pages. A document fails
  when `--fail-on` matches it.
* **A stable JSON.** Every JSON report now starts with `schemaVersion`, the `tool` name and
  version, and a `gate` object (`failOn`, `failed`, `exitCode`), so a script reads the outcome from
  the file. Errors are reported in the same shape (`"result": "error"`). The format is described by
  `docs/ktrdiff-report.schema.json`, attached to each release.
* **Whole Git revisions.** `ktrdiff git OLD NEW` compares every Pentaho document of two commits,
  branches or tags; add `-- folder/` for one folder. Before, it took a single file.
* **Readable folder reports.** The text report of a folder shows the changes of each file, not
  only its status.
* Exit codes are unchanged: `0` done, `1` when `--fail-on` matches, `2` on errors.
* Releases: every new version has its own page on GitHub, with these notes and the tool to download.

## 0.4.0-dev

* Folders: a file with the same name found in another folder is reported as moved (new status
  `moved`, counted in the JSON summary) only when its content is identical; an edited one is a
  removal and an addition. Before, any unique same-named file was paired as renamed.
* Folders: `--no-subfolders` (and the `subfolders: false` option of `compareDirectories`) compares
  only the files at the top of each folder; the files left out are counted in a
  `subfolders_excluded` warning.

## 0.3.1-dev

* Documentation: no more links to files that are not part of this repository.

## 0.3.0-dev

First public version of the KTRDiff engine.

* Compares two versions of Pentaho Data Integration transformations (`.ktr`), jobs (`.kjb`),
  database connections (`.kdb`) or whole folders, by steps, fields, queries and hops.
* Matches steps by identity, so renamed steps are reported as renamed, not as added + removed.
* Semantic comparison of Table input, Select values, Filter rows, Modified JavaScript value and
  many job entries; every other step is compared field by field, unknown XML is always reported.
* Classifies every change (functional, layout, metadata, configuration, potentially functional,
  unknown) and filters the presentation with the quick, advanced and custom modes.
* Single-file Node CLI (`ktrdiff.mjs`, Node 22+): text, JSON and HTML reports, folder comparison,
  Git revisions, `--fail-on` for CI builds.
* Hardened XML reading, nothing in a document is executed, secrets are redacted in every output.
