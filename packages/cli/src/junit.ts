// JUnit XML, the report every build server shows by itself (Jenkins `junit`, GitLab, Azure DevOps):
// one test case per document, failed when the --fail-on condition matches it.
//
//   <testsuites> ─ <testsuite name="ktrdiff"> ─ <testcase name="etl/customers.ktr">
//                                                 ├ <failure message="6 functional, …"> the text report
//                                                 ├ <error message="[invalid_xml] …">
//                                                 └ <system-out> the text report: it changed, but passes

export interface JUnitCase {
  /** The document: its path, or "old → new". */
  name: string;
  status: 'passed' | 'failed' | 'error';
  /** One line: what changed, or what went wrong. */
  message: string;
  /** The readable report of the document; empty for an unchanged one. */
  output: string;
}

export function junitXml(cases: readonly JUnitCase[]): string {
  const count = (status: JUnitCase['status']): number => cases.filter((c) => c.status === status).length;
  const totals = `tests="${cases.length}" failures="${count('failed')}" errors="${count('error')}"`;
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="ktrdiff" ${totals}>`,
    `  <testsuite name="ktrdiff" ${totals} skipped="0">`,
  ];
  for (const c of cases) {
    const open = `    <testcase classname="ktrdiff" name="${attribute(c.name)}"`;
    if (c.status === 'passed' && c.output === '') { out.push(open + ' />'); continue; }
    const tag = c.status === 'failed' ? 'failure' : c.status === 'error' ? 'error' : 'system-out';
    const message = c.status === 'passed' ? '' : ` message="${attribute(c.message)}"`;
    out.push(open + '>', `      <${tag}${message}>${content(c.output)}</${tag}>`, '    </testcase>');
  }
  out.push('  </testsuite>', '</testsuites>');
  return out.join('\n');
}

/** Characters XML 1.0 cannot hold, not even escaped (a script may carry them), become U+FFFD. */
// eslint-disable-next-line no-control-regex
const valid = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd');
const content = (s: string): string => valid(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const attribute = (s: string): string => content(s).replaceAll('"', '&quot;').replace(/\s+/g, ' ');
