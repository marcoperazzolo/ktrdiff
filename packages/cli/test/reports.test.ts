// What a build reads: the JSON contract (docs/ktrdiff-report.schema.json checked on real output), the
// junit report, --report files beside the text, the gate, and errors reported in every format.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { repoRoot } from '../../../parity/lib/cases.ts';
import { junitXml } from '../src/junit.ts';
import { main } from '../src/main.ts';

const FIXTURE = join(repoRoot, 'fixtures', 'steps', '004-step-renamed-and-modified');
const BEFORE = join(FIXTURE, 'before', 'canonical-flow.ktr'), AFTER = join(FIXTURE, 'after', 'canonical-flow.ktr');
const DIRS = join(repoRoot, 'parity', 'probes', 'directories', 'added-removed');

let cwd: string;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'ktrdiff-reports-')); });
afterEach(() => { rmSync(cwd, { recursive: true, force: true }); });

function cli(...args: string[]): { exit: number; stdout: string; stderr: string } {
  let stdout = '', stderr = '';
  const exit = main(args, { stdout: (t) => { stdout += t; }, stderr: (t) => { stderr += t; }, cwd, home: null });
  return { exit, stdout, stderr };
}
const read = (file: string): string => readFileSync(join(cwd, file), 'utf8');

// ---- a JSON Schema checker for the keywords our schema uses: no dependency for one test
type Schema = { [key: string]: unknown };
const SCHEMA = JSON.parse(readFileSync(join(repoRoot, 'docs', 'ktrdiff-report.schema.json'), 'utf8')) as Schema;
const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

function violations(value: unknown, schema: Schema, at = '$'): string[] {
  if (typeof schema['$ref'] === 'string') {
    return violations(value, (SCHEMA['$defs'] as Record<string, Schema>)[schema['$ref'].replace('#/$defs/', '')]!, at);
  }
  if (Array.isArray(schema['oneOf'])) {
    const results = (schema['oneOf'] as Schema[]).map((s) => violations(value, s, at));
    return results.filter((r) => r.length === 0).length === 1 ? [] : [`${at}: matches ${results.filter((r) => r.length === 0).length} of oneOf`, ...results.sort((a, b) => a.length - b.length)[0]!];
  }
  if ('const' in schema && value !== schema['const']) return [`${at}: ${JSON.stringify(value)} is not ${JSON.stringify(schema['const'])}`];
  if (Array.isArray(schema['enum']) && !schema['enum'].includes(value)) return [`${at}: ${JSON.stringify(value)} not in enum`];
  if (schema['type'] !== undefined) {
    const types = [schema['type']].flat() as string[], type = typeOf(value);
    if (!types.includes(type) && !(type === 'number' && types.includes('integer') && Number.isInteger(value))) return [`${at}: ${type} instead of ${types.join('|')}`];
  }
  const out: string[] = [];
  if (Array.isArray(value) && schema['items']) value.forEach((v, i) => out.push(...violations(v, schema['items'] as Schema, `${at}[${i}]`)));
  if (typeOf(value) === 'object' && schema['type'] === 'object') {
    const o = value as Record<string, unknown>, properties = (schema['properties'] ?? {}) as Record<string, Schema>;
    for (const key of (schema['required'] ?? []) as string[]) if (!(key in o)) out.push(`${at}.${key}: missing`);
    for (const [key, v] of Object.entries(o)) {
      if (properties[key]) out.push(...violations(v, properties[key], `${at}.${key}`));
      else if (schema['additionalProperties'] === false) out.push(`${at}.${key}: not in the schema`);
      else if (typeof schema['additionalProperties'] === 'object') out.push(...violations(v, schema['additionalProperties'] as Schema, `${at}.${key}`));
    }
  }
  return out;
}

describe('json report', () => {
  it('follows docs/ktrdiff-report.schema.json: files, folders and errors, in every mode', () => {
    const runs = [
      ...['quick', 'advanced', 'custom'].flatMap((mode) => [[BEFORE, AFTER, '--mode', mode], ['dir', join(DIRS, 'before'), join(DIRS, 'after'), '--mode', mode]]),
      [BEFORE, AFTER, '--show-xml-paths', '--show-raw', '--mode', 'advanced'],
      ['dir', join(repoRoot, 'fixtures', 'sql'), join(repoRoot, 'fixtures', 'scripts')],
      ['nope.ktr', AFTER], ['dir', 'nope', DIRS], [BEFORE, AFTER, '--config', 'nope.yml'],
    ];
    for (const args of runs) {
      const report = JSON.parse(cli(...args, '--format', 'json').stdout) as unknown;
      expect(violations(report, SCHEMA), args.join(' ')).toEqual([]);
    }
    // The checker itself: an unknown key or a wrong type is a violation.
    const report = JSON.parse(cli(BEFORE, AFTER, '--format', 'json').stdout) as Record<string, unknown>;
    expect(violations({ ...report, surprise: 1 }, SCHEMA)).not.toEqual([]);
    expect(violations({ ...report, changes: 'none' }, SCHEMA)).not.toEqual([]);
  });

  it('says which tool wrote it and whether the gate matched, with the exit code', () => {
    const r = cli(BEFORE, AFTER, '--format', 'json', '--fail-on', 'functional');
    expect(r.exit).toBe(1);
    expect(JSON.parse(r.stdout)).toMatchObject({ schemaVersion: 1, tool: { name: 'ktrdiff' }, gate: { failOn: 'functional', failed: true, exitCode: 1 } });
    expect(JSON.parse(cli(BEFORE, AFTER, '--format', 'json').stdout)).toMatchObject({ gate: { failOn: 'none', failed: false, exitCode: 0 } });
  });

  it('an input error is a report too, on stdout and in the files asked for', () => {
    writeFileSync(join(cwd, 'last.json'), '{"gate":{"exitCode":0}}');
    const r = cli('nope.ktr', AFTER, '--format', 'json', '--report', 'json=last.json', '--report', 'junit=last.xml');
    expect(r).toMatchObject({ exit: 2, stderr: 'ktrdiff: file not found: nope.ktr\n' });
    const expected = { gate: { exitCode: 2 }, result: 'error', errors: [{ code: 'input_error', message: 'file not found: nope.ktr' }] };
    expect(JSON.parse(r.stdout)).toMatchObject(expected);
    expect(JSON.parse(read('last.json'))).toMatchObject(expected);
    expect(read('last.xml')).toContain('<error message="file not found: nope.ktr">');
  });
});

describe('--report and junit', () => {
  it('writes the files beside the text, creating their folder', () => {
    const r = cli('dir', join(DIRS, 'before'), join(DIRS, 'after'), '--fail-on', 'any', '--report', 'json=build/reports/k.json', '--report', 'junit=build/reports/k.xml');
    expect(r.exit).toBe(1);
    expect(r.stdout.startsWith('KTRDiff directory comparison\n')).toBe(true);
    expect(JSON.parse(read('build/reports/k.json'))).toMatchObject({ scope: 'directory', gate: { failed: true } });
    expect(read('build/reports/k.xml')).toMatch(/<testsuites name="ktrdiff" tests="\d+" failures="[1-9]\d*" errors="0">/);
    expect(cli(BEFORE, AFTER, '--report', 'json').exit).toBe(2);
    expect(cli(BEFORE, AFTER, '--report', 'pdf=x.pdf').stderr).toContain('Unknown format: pdf');
  });

  it('one case per document: failed by the gate, changed but passing, unchanged', () => {
    for (const side of ['b', 'a']) mkdirSync(join(cwd, side));
    cpSync(BEFORE, join(cwd, 'b', 'changed.ktr')); cpSync(AFTER, join(cwd, 'a', 'changed.ktr'));
    for (const side of ['b', 'a']) cpSync(BEFORE, join(cwd, side, 'same.ktr'));
    const gated = cli('dir', 'b', 'a', '--format', 'junit', '--fail-on', 'functional');
    expect(gated.exit).toBe(1);
    expect(gated.stdout).toMatch(/<testcase classname="ktrdiff" name="changed\.ktr">\n\s+<failure message="\d+ functional[^"]*">[\s\S]*STEP RENAMED/);
    expect(gated.stdout).toContain('<testcase classname="ktrdiff" name="same.ktr" />');
    const open = cli('dir', 'b', 'a', '--format', 'junit');
    expect(open.exit).toBe(0);
    expect(open.stdout).toContain('failures="0"');
    expect(open.stdout).toContain('<system-out>');
  });

  it('escapes markup and replaces what XML cannot hold', () => {
    const xml = junitXml([{ name: 'a "b" <c>.ktr', status: 'failed', message: 'x & y\nz', output: 'if (a < b) \u0000 \ud800 😀' }]);
    expect(xml).toContain('name="a &quot;b&quot; &lt;c&gt;.ktr"');
    expect(xml).toContain('message="x &amp; y z"');
    expect(xml).toContain('if (a &lt; b) \ufffd \ufffd 😀');
  });

  it('a misspelt gate never lets a build pass: exit 2 before comparing, folders too', () => {
    for (const args of [[BEFORE, AFTER], ['dir', join(DIRS, 'before'), join(DIRS, 'after')]]) {
      expect(cli(...args, '--fail-on', 'functionl')).toMatchObject({ exit: 2, stdout: '', stderr: 'ktrdiff: unknown --fail-on value: functionl\n' });
    }
  });
});

describe('folder text', () => {
  it('opens with the counts, and gives each changed file one summary line; unchanged files are only counted', () => {
    for (const side of ['b', 'a']) mkdirSync(join(cwd, side));
    cpSync(BEFORE, join(cwd, 'b', 'changed.ktr')); cpSync(AFTER, join(cwd, 'a', 'changed.ktr'));
    for (const side of ['b', 'a']) cpSync(BEFORE, join(cwd, side, 'same.ktr'));
    const lines = cli('dir', 'b', 'a').stdout.split('\n');
    expect(lines.slice(0, 4)).toEqual(['KTRDiff directory comparison', '1 modified, 1 unchanged', '', 'MODIFIED  changed.ktr']);
    expect(lines[4]).toMatch(/^\d+ functional/);
    expect(lines.join('\n')).not.toContain('same.ktr');
    expect(lines.join('\n')).not.toContain('Summary');
  });
});

const hasGit = spawnSync('git', ['--version'], { windowsHide: true }).status === 0;
describe.skipIf(!hasGit)('git revisions as folders', () => {
  it('compares every Pentaho document of two revisions, or of one folder, from any folder of the repository', () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test'); git('config', 'core.autocrlf', 'false');
    mkdirSync(join(cwd, 'etl')); mkdirSync(join(cwd, 'jobs è'));
    cpSync(BEFORE, join(cwd, 'etl', 'load.ktr')); cpSync(BEFORE, join(cwd, 'jobs è', 'same.ktr')); writeFileSync(join(cwd, 'README.md'), 'x');
    git('add', '.'); git('commit', '-qm', 'one');
    cpSync(AFTER, join(cwd, 'etl', 'load.ktr')); cpSync(BEFORE, join(cwd, 'etl', 'new.ktr'));
    git('add', '.'); git('commit', '-qm', 'two');

    const files = (...args: string[]) => (JSON.parse(cli('git', 'HEAD~1', 'HEAD', '--format', 'json', ...args).stdout) as
      { files: { afterPath: string; status: string }[] }).files.map((f) => [f.afterPath, f.status]);
    expect(files()).toEqual([['etl/load.ktr', 'modified'], ['etl/new.ktr', 'added'], ['jobs è/same.ktr', 'unchanged']]);
    expect(files('--', 'etl')).toEqual([['etl/load.ktr', 'modified'], ['etl/new.ktr', 'added']]);
    expect(cli('git', 'HEAD~1', 'HEAD', '--fail-on', 'functional').exit).toBe(1);
    expect(cli('git', 'HEAD~1', 'HEAD', '--', 'etl/load.ktr').stdout).toContain('STEP RENAMED');
    expect(cli('git', 'nope', 'HEAD')).toMatchObject({ exit: 2, stderr: 'ktrdiff: Invalid Git revision: nope\n' });
    // From a subfolder, paths are relative to it, as for any git command.
    cwd = join(cwd, 'etl');
    try {
      expect(files()).toEqual([['load.ktr', 'modified'], ['new.ktr', 'added']]);
      expect(cli('git', 'HEAD~1', 'HEAD', '--', 'load.ktr').stdout).toContain('STEP RENAMED');
    } finally { cwd = join(cwd, '..'); }
  }, 30_000); // Some thirty processes, one after the other: slow on a busy machine.
});
