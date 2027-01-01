import { describe, expect, it } from 'vitest';
import { hasOwnLook, hasWebPictures, isPixel, picturesFrom, placeOf, shownHtml, withoutPixels } from './mail-pictures';

describe('pictures from the web in mail', () => {
  it('finds pictures, backgrounds and CSS urls from the web, not ones in the mail itself', () => {
    expect(hasWebPictures('<img src="https://shop.example/a.png">')).toBe(true);
    expect(hasWebPictures("<td background='http://x.example/bg.jpg'>")).toBe(true);
    expect(hasWebPictures('<div style="background:url( https://x.example/b.png )">')).toBe(true);
    expect(hasWebPictures('<img src="cid:logo"><img src="data:image/png;base64,AA">')).toBe(false);
    expect(hasWebPictures('<p>See https://x.example/a.png</p>')).toBe(false);
  });
  it('tells a tracking pixel from a picture', () => {
    expect(isPixel('<img src="https://t.example/o.gif" width="1" height="1">')).toBe(true);
    expect(isPixel('<img src="https://t.example/o.gif" style="width:1px;height:1px">')).toBe(true);
    expect(isPixel('<img src="https://t.example/o.gif" style="display:none">')).toBe(true);
    expect(isPixel('<img src="https://t.example/o.gif" style="opacity:0">')).toBe(true);
    expect(isPixel('<img src="https://shop.example/hero.jpg" width="600" height="300">')).toBe(false);
    expect(isPixel('<img src="https://shop.example/hero.jpg" style="opacity:0.5">')).toBe(false);
    expect(isPixel('<img src="https://shop.example/hero.jpg" width="12">')).toBe(false);
  });
  it('drops only the pixels', () => {
    const html = '<p>Hi</p><img src="https://shop.example/hero.jpg" width="600"><img width=1 height=1 src="https://t.example/o.gif">';
    expect(withoutPixels(html)).toBe('<p>Hi</p><img src="https://shop.example/hero.jpg" width="600">');
  });
  it('remembers senders by address or by place', () => {
    expect(placeOf('News@Shop.Example')).toBe('@shop.example');
    expect(picturesFrom(['news@shop.example'], 'News@shop.example')).toBe(true);
    expect(picturesFrom(['@github.com'], 'noreply@github.com')).toBe(true);
    expect(picturesFrom(['@github.com'], 'x@notgithub.com')).toBe(false);
    expect(picturesFrom(undefined, 'a@b.example')).toBe(false);
  });
});

describe('the HTML as shown', () => {
  const mail = '<html><head><link rel="stylesheet" href="https://x.example/a.css"><script>alert(1)</script><base href="https://x.example/"></head><body background="https://x.example/bg.jpg"><p style="background:url(\'https://x.example/b.png\')">Hi <a href="https://shop.example/sale">Sale</a></p><img alt="a>b" src="https://shop.example/coat.jpg" width="600"><img src="//t.example/o.gif" width="1" height="1"><iframe src="https://x.example/f"></iframe><img src="cid:logo"></body></html>';
  it('held back, loads nothing from the web but keeps links', () => {
    const out = shownHtml(mail, false);
    expect(out).not.toMatch(/\s(src|href|background|srcset)\s*=\s*["']?\s*(https?:)?\/\/(?!shop\.example\/sale)/i);
    expect(out).not.toMatch(/url\(\s*["']?https?:/i);
    expect(out).not.toMatch(/<script|<link|<base|<iframe/i);
    expect(out).toContain('<a href="https://shop.example/sale">');
    expect(out).toContain('data-held-src="https://shop.example/coat.jpg"');
    expect(out).toContain('src="cid:logo"');
  });
  it('shown, loads its pictures but never the pixel, scripts or style sheets', () => {
    const out = shownHtml(mail, true);
    expect(out).toContain('<img alt="a>b" src="https://shop.example/coat.jpg" width="600">');
    expect(out).toContain('background="https://x.example/bg.jpg"');
    expect(out).not.toContain('t.example');
    expect(out).not.toMatch(/<script|<link|<base|<iframe/i);
  });
  it('sees pictures linked without a scheme', () => {
    expect(hasWebPictures('<img src="//cdn.example/a.png">')).toBe(true);
  });
});

describe('an email with a look of its own', () => {
  it('has colors, a style sheet or pictures; plain words, even formatted, do not', () => {
    for (const own of ['<table bgcolor="#eee"><tr><td>Hi</td></tr></table>', '<p style="margin:0;color:#333">Hi</p>', "<div style='background-color:#fff'>Hi</div>", '<img src="cid:logo">', '<style>p{color:red}</style><p>Hi</p>', '<font color="red">Hi</font>']) expect(hasOwnLook(own), own).toBe(true);
    for (const plain of ['<h1>Receipt</h1><p>Paid <b>$45</b></p>', '<div style="font-size:14px">The background: a color: blue</div>', '<p>Hi <a href="https://example.com/?bgcolor">there</a></p>']) expect(hasOwnLook(plain), plain).toBe(false);
  });
});
