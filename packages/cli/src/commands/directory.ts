// Recursive comparison of two folders of .ktr/.kjb/.kdb documents (only their top level with
// --no-subfolders), read from disk or from two Git revisions (git.ts).

import { resolve } from 'node:path';
import {
  compareDirectories, directoryJson, renderText, type DiffConfig, type DirectoryResult, type DocumentInput, type FileDiff,
} from '@ktrdiff/core';
import { readDirectory } from '../fs-input.ts';
import type { CliIo } from '../io.ts';
import { checkOptions, emit, guarded, type Format } from '../reports.ts';
import { documentCase, gateMatches } from './compare.ts';
import { buildConfig, type CompareOptions } from './options.ts';

const FORMATS: readonly Format[] = ['text', 'json', 'junit'];
const unsupported = (): string => 'Directory output supports text, json or junit';
/** Statuses in reading order, as the web page lists them. */
const ORDER = ['error', 'added', 'removed', 'renamed', 'moved', 'modified', 'unchanged'] as const;

export function runDirectory(before: string, after: string, options: CompareOptions, io: CliIo): number {
  return guarded(options, io, () => {
    const config = buildConfig(options, io);
    checkOptions(options, config, FORMATS, unsupported);
    return compareFolders(readDirectory(resolve(io.cwd, before), before), readDirectory(resolve(io.cwd, after), after),
      options, config, io);
  });
}

export function compareFolders(before: DocumentInput[], after: DocumentInput[], options: CompareOptions,
  config: DiffConfig, io: CliIo): number {
  const result = compareDirectories(before, after, config, { subfolders: options.subfolders !== false });
  return emit({
    failed: result.files.some((f) => fileFails(f, config)),
    errors: result.files.some((f) => f.changeSet.errors.length > 0),
    formats: FORMATS, unsupported,
    text: () => renderDirectoryText(result, config),
    html: () => { throw new Error('unreachable: rejected by checkOptions'); },
    json: () => directoryJson(result, config),
    cases: () => result.files.map((f) => documentCase(shownPath(f, ' → '), f.changeSet, fileFails(f, config), config,
      f.status === 'unchanged' || f.status === 'modified' ? '' : f.status)),
  }, options, config, io);
}

/** A file that appeared, disappeared or changed place is a functional change of the folder. */
function fileFails(f: FileDiff, config: DiffConfig): boolean {
  const failOn = config.failOn.toLowerCase();
  return gateMatches(f.changeSet, config)
    || ((failOn === 'any' || failOn === 'functional') && ['added', 'removed', 'renamed', 'moved'].includes(f.status));
}

const shownPath = (f: FileDiff, arrow: string): string =>
  f.beforePath !== null && f.afterPath !== null && f.beforePath !== f.afterPath
    ? f.beforePath + arrow + f.afterPath : f.afterPath ?? f.beforePath ?? '';

/** The counts first, then each file that is not the same; unchanged files are only counted. */
function renderDirectoryText(result: DirectoryResult, config: DiffConfig): string {
  const counts = ORDER.map((status) => [status, result.files.filter((f) => f.status === status).length] as const)
    .filter(([, n]) => n > 0).map(([status, n]) => `${n} ${status}`);
  let text = 'KTRDiff directory comparison\n' + (counts.join(', ') || 'no documents') + '\n';
  for (const file of result.files) {
    if (file.status === 'unchanged') continue;
    text += '\n' + file.status.toUpperCase() + '  ' + shownPath(file, ' -> ') + '\n' + renderText(file.changeSet, config, true);
  }
  for (const w of result.warnings) text += 'WARNING: ' + w.message + '\n';
  return text.trimEnd();
}
