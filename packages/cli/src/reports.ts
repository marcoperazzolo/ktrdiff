// What a run writes: one result, for people and for machines.
//
//   result ──▶ --format FORMAT        stdout (or --output FILE), text by default
//         └──▶ --report FORMAT=FILE   any number of files besides it: a build shows the text in its
//                                     log and keeps json or junit for the tools that read them
//
// The gate is what a build needs to know: which --fail-on was asked, whether it matched, the exit code.
//   0 completed · 1 the gate matched · 2 input, parsing or configuration error
// An input error is reported too (json, junit), so a stale file of the previous build never passes for new.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DirectoryInputError, type DiffConfig, type Json } from '@ktrdiff/core';
import cliPackage from '../package.json' with { type: 'json' };
import { colorizeReport, parseColorMode, useColor } from './color.ts';
import type { CompareOptions } from './commands/options.ts';
import { CliError, isFsError, type CliIo } from './io.ts';
import { junitXml, type JUnitCase } from './junit.ts';

export type Format = 'text' | 'json' | 'html' | 'junit';
const FAIL_ON = ['none', 'any', 'functional', 'unknown'];

/** A finished comparison, ready to be written in any format. */
export interface Report {
  /** The --fail-on condition matched. */
  failed: boolean;
  /** Some document could not be read. */
  errors: boolean;
  /** Formats this result has, and the message for the others. */
  formats: readonly Format[];
  unsupported: (format: string) => string;
  text(): string;
  html(): string;
  json(): Record<string, Json>;
  cases(): JUnitCase[];
}

export interface Target { format: string; file: string }

/** `--report json=build/ktrdiff.json`. */
export function parseReportTarget(value: string): Target {
  const at = value.indexOf('=');
  if (at <= 0 || at === value.length - 1) throw new CliError(`Invalid --report value: ${value} (use FORMAT=FILE, e.g. json=ktrdiff.json)`);
  return { format: value.slice(0, at).toLowerCase(), file: value.slice(at + 1) };
}

/** Rejects a format or a --fail-on nobody knows before any work: a typo must never let a build pass. */
export function checkOptions(options: CompareOptions, config: DiffConfig, formats: readonly Format[], unsupported: (format: string) => string): void {
  for (const format of [options.format, ...options.reports.map((r) => r.format)]) {
    if (!formats.includes(format.toLowerCase() as Format)) throw new CliError(unsupported(format));
  }
  parseColorMode(options.color);
  if (!FAIL_ON.includes(config.failOn.toLowerCase())) throw new CliError('unknown --fail-on value: ' + config.failOn.toLowerCase());
}

/** Writes the report in every format asked for and returns the exit code. */
export function emit(report: Report, options: CompareOptions, config: DiffConfig, io: CliIo): number {
  checkOptions(options, config, report.formats, report.unsupported);
  const exitCode = report.errors ? 2 : report.failed ? 1 : 0;
  const render = (format: string): string => {
    switch (format.toLowerCase() as Format) {
      case 'json': return envelope(report.json(), config.failOn, report.failed, exitCode);
      case 'junit': return junitXml(report.cases());
      case 'html': return report.html();
      default: return report.text();
    }
  };
  const text = options.format.toLowerCase() === 'text';
  const main = render(options.format);
  if (options.output !== undefined) {
    write(options.output, main, io);
    io.stderr('ktrdiff: report written to ' + options.output + '\n');
  } else {
    io.stdout((text && useColor(parseColorMode(options.color), io.colorTerminal) ? colorizeReport(main) : main) + '\n');
  }
  for (const { format, file } of options.reports) {
    write(file, render(format), io);
    io.stderr(`ktrdiff: ${format} report written to ${file}\n`);
  }
  return exitCode;
}

/** Runs a command body; an input error goes to stderr and to the machine reports asked for (exit 2). */
export function guarded(options: CompareOptions, io: CliIo, body: () => number): number {
  try {
    return body();
  } catch (e) {
    if (!(e instanceof CliError || e instanceof DirectoryInputError || isFsError(e))) throw e;
    io.stderr('ktrdiff: ' + e.message + '\n');
    writeError(e.message, options, io);
    return 2;
  }
}

function writeError(message: string, options: CompareOptions, io: CliIo): void {
  const render = (format: string): string | null => {
    if (format === 'junit') return junitXml([{ name: 'ktrdiff', status: 'error', message, output: message }]);
    if (format !== 'json') return null;
    return envelope({ schemaVersion: 1, result: 'error', errors: [{ code: 'input_error', message, side: null }] },
      options.failOn ?? 'none', false, 2);
  };
  const main = render(options.format.toLowerCase());
  try {
    if (main !== null && options.output === undefined) io.stdout(main + '\n');
    else if (main !== null) write(options.output!, main, io);
    for (const { format, file } of options.reports) {
      const report = render(format);
      if (report !== null) write(file, report, io);
    }
  } catch { /* the report file itself is the problem: stderr already says it */ }
}

/** `tool` and `gate` come right after the schema version, then the comparison as the engine gives it. */
function envelope({ schemaVersion, ...rest }: Record<string, Json>, failOn: string, failed: boolean, exitCode: number): string {
  return JSON.stringify({
    schemaVersion,
    tool: { name: 'ktrdiff', version: cliPackage.version },
    gate: { failOn: failOn.toLowerCase(), failed, exitCode },
    ...rest,
  }, null, 2);
}

function write(file: string, text: string, io: CliIo): void {
  const path = resolve(io.cwd, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
}
