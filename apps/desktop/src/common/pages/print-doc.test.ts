import { describe, expect, it } from 'vitest';
import { emailToPrint, pagesToPrint } from './print-doc';

const head = { subject: 'Offer <b>today</b>', lines: [['From', 'Priya'], ['Cc', '']] as const };

describe('an email to print', () => {
  it('keeps the message as it is shown, policy first, under who it is from', () => {
    const shown = '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"></head><body><p>Hello</p></body></html>';
    const out = emailToPrint(head, shown, 'unused');
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<title>'));
    expect(out).toContain('<b>From</b> Priya');
    expect(out.indexOf('Priya')).toBeLessThan(out.indexOf('<p>Hello</p>'));
    expect(out).not.toContain('unused');
  });
  it('writes plain text as text, never as HTML, and leaves out empty lines', () => {
    const out = emailToPrint(head, null, '<script>alert(1)</script>');
    expect(out).toContain('&lt;script&gt;');
    expect(out).toContain('Offer &lt;b&gt;today&lt;/b&gt;');
    expect(out).not.toContain('<b>Cc</b>');
  });
});

describe('pages to print', () => {
  it('gives each page a sheet of its own size', () => {
    const out = pagesToPrint('Lease', [{ src: 'data:a', width: 612, height: 792 }, { src: 'data:b', width: 792, height: 612 }]);
    expect(out).toContain('@page p0{size:612pt 792pt;margin:0}');
    expect(out).toContain('@page p1{size:792pt 612pt;margin:0}');
    expect(out.match(/break-before:page/g)).toHaveLength(1);
  });
});
