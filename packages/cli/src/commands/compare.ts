// Compare two documents (or two folders): the result, its --fail-on gate and its formats; what is
// written where, and the exit code, is reports.ts.

import { basename, resolve } from 'node:path';
import {
  changeSetJson, compareDocuments, renderHtml, renderText, summaryLine, type ChangeSet, type DiffConfig,
} from '@ktrdiff/core';
import { isDirectory, isRegularFile, readDocument } from '../fs-input.ts';
import { CliError, type CliIo } from '../io.ts';
import { checkOptions, emit, guarded, type Format } from '../reports.ts';
import { runDirectory } from './directory.ts';
import { buildConfig, type CompareOptions } from './options.ts';

const FORMATS: readonly Format[] = ['text', 'json', 'html', 'junit'];
const unsupported = (format: string): string => 'Unknown format: ' + format + ' (use text, json, html or junit)';

export function runCompare(before: string, after: string, options: CompareOptions, io: CliIo): number {
  const beforePath = resolve(io.cwd, before);
  const afterPath = resolve(io.cwd, after);
  if (isDirectory(beforePath) && isDirectory(afterPath)) return runDirectory(before, after, options, io);
  return guarded(options, io, () => {
    const config = buildConfig(options, io);
    checkOptions(options, config, FORMATS, unsupported);
    for (const [shown, p] of [[before, beforePath], [after, afterPath]] as const) {
      if (!isRegularFile(p)) throw new CliError('file not found: ' + shown);
    }
    const start = performance.now();
    const changeSet = compareDocuments(readDocument(beforePath, options.pentahoVersion),
      readDocument(afterPath, options.pentahoVersion), config);
    if (config.verbose) {
      io.stderr(`ktrdiff: compared ${basename(beforePath)} vs ${basename(afterPath)} in `
        + `${Math.floor(performance.now() - start)} ms (${changeSet.changes.length} changes, `
        + `${changeSet.warnings.length} warnings)\n`);
    }
    const names = [basename(beforePath), basename(afterPath)];
    return report(changeSet, names[0] === names[1] ? names[0]! : names.join(' → '), config, options, io);
  });
}

/** Writes the comparison of one document, called `name` in the junit report. */
export function report(changeSet: ChangeSet, name: string, config: DiffConfig, options: CompareOptions, io: CliIo): number {
  const failed = gateMatches(changeSet, config);
  return emit({
    failed, errors: changeSet.errors.length > 0, formats: FORMATS, unsupported,
    text: () => renderText(changeSet, config),
    html: () => renderHtml(changeSet, config),
    json: () => changeSetJson(changeSet, config),
    cases: () => [documentCase(name, changeSet, failed, config)],
  }, options, config, io);
}

/** One document as a junit case: its errors, or its changes when there are any. */
export function documentCase(name: string, changeSet: ChangeSet, failed: boolean, config: DiffConfig, status = ''): {
  name: string; status: 'passed' | 'failed' | 'error'; message: string; output: string;
} {
  const errors = changeSet.errors.map((e) => `[${e.code}] ${e.message ?? ''}`);
  const changed = changeSet.changes.length > 0 || status !== '';
  return {
    name,
    status: errors.length > 0 ? 'error' : failed ? 'failed' : 'passed',
    message: errors.join('; ') || [status, summaryLine(changeSet, config)].filter(Boolean).join(': '),
    output: errors.length > 0 || changed ? renderText(changeSet, config, true).trimEnd() : '',
  };
}

/** Whether the --fail-on condition matches these changes (Spoon's own volatile ones never do). */
export function gateMatches(changeSet: ChangeSet, config: DiffConfig): boolean {
  switch (config.failOn.toLowerCase()) {
    case 'any': return changeSet.changes.some((c) => !c.volatile);
    case 'functional': return changeSet.changes.some((c) => c.classification === 'functional');
    case 'unknown': return changeSet.changes.some((c) => c.classification === 'unknown');
    default: return false;
  }
}
