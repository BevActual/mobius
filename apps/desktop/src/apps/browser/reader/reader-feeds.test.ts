import { describe, expect, it } from 'vitest';
import { ageWords, discoverFeed, dueFeeds, feedAddress, isFeed, itemsOf, markAllRead, markRead, newFeed, parseFeedXml, readFeeds, readOpml, refreshFeed, unreadOf, writeFeeds, writeOpml, type Feed } from './reader-feeds';

const RSS = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<title>Slow Travel &amp; Food</title><link>https://slow.example/</link>
<item><title>Lisbon in winter</title><link>https://slow.example/lisbon</link><guid isPermaLink="false">post-2</guid>
<pubDate>Tue, 08 Dec 2026 09:00:00 GMT</pubDate><description><![CDATA[<p>Nine rooms in <b>Príncipe Real</b>.</p>]]></description></item>
<item><title>Porto</title><link>/porto</link><pubDate>Mon, 07 Dec 2026 09:00:00 GMT</pubDate><description>&lt;p&gt;Port wine &amp;amp; bridges&lt;/p&gt;</description></item>
<item><title>No link</title></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">The Weekly Letter</title>
<link href="https://letter.example/feed.xml" rel="self"/><link href="https://letter.example/"/>
<entry><title>Issue 12</title><link rel="alternate" href="https://letter.example/12"/><link rel="replies" href="https://letter.example/12#c"/>
<id>tag:letter.example,2026:12</id><updated>2026-12-09T10:00:00Z</updated><summary>What we read this week.</summary></entry>
</feed>`;

describe('reader feeds', () => {
  it('reads RSS 2.0: titles, absolute links, guids, dates and plain summaries, newest first', () => {
    const got = parseFeedXml(RSS, 'https://slow.example/feed');
    if ('problem' in got) throw new Error(got.problem);
    expect(got.title).toBe('Slow Travel & Food');
    expect(got.site).toBe('https://slow.example/');
    expect(got.items.map((i) => i.title)).toEqual(['Lisbon in winter', 'Porto']);
    expect(got.items[0]).toMatchObject({ id: 'post-2', link: 'https://slow.example/lisbon', published: '2026-12-08T09:00:00.000Z', summary: 'Nine rooms in Príncipe Real.' });
    expect(got.items[1]).toMatchObject({ id: 'https://slow.example/porto', link: 'https://slow.example/porto', summary: 'Port wine & bridges' });
  });

  it('reads Atom, taking the alternate link and not the replies', () => {
    const got = parseFeedXml(ATOM, 'https://letter.example/feed.xml');
    if ('problem' in got) throw new Error(got.problem);
    expect(got.title).toBe('The Weekly Letter');
    expect(got.site).toBe('https://letter.example/');
    expect(got.items).toEqual([{ id: 'tag:letter.example,2026:12', title: 'Issue 12', link: 'https://letter.example/12', published: '2026-12-09T10:00:00.000Z', summary: 'What we read this week.' }]);
  });

  it('says when a page is not a feed, and finds the feed a page names', () => {
    const page = '<html><head><link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" title="RSS" href="/feed.xml"></head><body>Hi</body></html>';
    expect(isFeed(page)).toBe(false);
    expect(parseFeedXml(page, 'https://x.example/')).toEqual({ problem: 'That address is not a feed.' });
    expect(discoverFeed(page, 'https://x.example/blog/')).toBe('https://x.example/feed.xml');
    expect(discoverFeed('<link rel="alternate" hreflang="fr" href="/fr">', 'https://x.example/')).toBeNull();
    expect(isFeed(ATOM)).toBe(true);
  });

  it('keeps what was read when a feed is read again, and starts a new feed with only the newest unread', () => {
    const items = Array.from({ length: 8 }, (_, n) => ({ id: `i${n}`, title: `Item ${n}`, link: `https://s.example/${n}`, published: `2026-12-0${9 - n}T00:00:00.000Z` }));
    const feed = newFeed('https://s.example/feed', { title: 'S', items }, new Date('2026-12-10T00:00:00Z'), 3);
    expect(unreadOf(feed)).toBe(3);
    const read = markRead({ version: 1, feeds: [feed] }, feed.id, 'i0').feeds[0]!;
    expect(unreadOf(read)).toBe(2);
    const fresh = [{ id: 'new', title: 'New', link: 'https://s.example/new', published: '2026-12-10T00:00:00.000Z' }, ...items.slice(0, 2)];
    const again = refreshFeed({ ...read, problem: 'was down' }, { title: 'S2', items: fresh }, new Date('2026-12-10T01:00:00Z'));
    expect(again.problem).toBeUndefined();
    expect(again.title).toBe('S2');
    expect(again.items.map((i) => i.id).slice(0, 3)).toEqual(['new', 'i0', 'i1']);
    expect(again.items.find((i) => i.id === 'i0')?.read).toBe(true);
    expect(again.items).toHaveLength(9);
    expect(again.checked).toBe('2026-12-10T01:00:00.000Z');
  });

  it('lists every feed together, marks all read, and knows which are due', () => {
    const a: Feed = { id: 'a', url: 'a', title: 'A', checked: '2026-12-10T00:00:00.000Z', items: [{ id: '1', title: 'One', link: 'https://a/1', published: '2026-12-01T00:00:00.000Z' }] };
    const b: Feed = { id: 'b', url: 'b', title: 'B', checked: '2026-12-10T00:50:00.000Z', items: [{ id: '2', title: 'Two', link: 'https://b/2', published: '2026-12-02T00:00:00.000Z' }] };
    const feeds = { version: 1 as const, feeds: [a, b] };
    expect(itemsOf(feeds, 'all').map((i) => [i.title, i.feedTitle])).toEqual([['Two', 'B'], ['One', 'A']]);
    expect(itemsOf(markAllRead(feeds, 'a'), 'all').map((i) => !!i.read)).toEqual([false, true]);
    expect(dueFeeds(feeds, new Date('2026-12-10T01:00:00Z')).map((f) => f.id)).toEqual(['a']);
    expect(readFeeds(writeFeeds(feeds))).toEqual(feeds);
    expect(readFeeds('not json')).toEqual({ version: 1, feeds: [] });
  });

  it('turns what is typed into a feed address, and says ages short', () => {
    expect(feedAddress('feed://slow.example/rss')).toBe('https://slow.example/rss');
    expect(feedAddress('slow.example')).toBe('https://slow.example/');
    expect(feedAddress('   ')).toBeNull();
    const now = new Date('2026-12-10T12:00:00');
    expect(ageWords(new Date('2026-12-10T11:30:00').toISOString(), now)).toBe('30 min ago');
    expect(ageWords(new Date('2026-12-10T09:00:00').toISOString(), now)).toBe('3 h ago');
    expect(ageWords(new Date('2026-12-09T09:00:00').toISOString(), now)).toBe('Yesterday');
  });
});

describe('OPML', () => {
  it('reads the feeds out of another reader\'s file, nested in folders, each once', () => {
    const opml = `<?xml version="1.0"?><opml version="1.0"><head><title>Feedly</title></head><body>
      <outline text="Tech" title="Tech">
        <outline type="rss" text="Ars &amp; More" title="Ars &amp; More" xmlUrl="https://feeds.arstechnica.com/arstechnica/index" htmlUrl="https://arstechnica.com"/>
        <outline type="rss" text="Daring Fireball" xmlurl='https://daringfireball.net/feeds/main'/>
      </outline>
      <outline type="rss" text="Again" xmlUrl="https://daringfireball.net/feeds/main"/>
      <outline text="No feed here"/>
    </body></opml>`;
    expect(readOpml(opml)).toEqual([
      { url: 'https://feeds.arstechnica.com/arstechnica/index', title: 'Ars & More' },
      { url: 'https://daringfireball.net/feeds/main', title: 'Daring Fireball' },
    ]);
    expect(readOpml('<rss><channel/></rss>')).toEqual([]);
  });
  it('writes what it reads back', () => {
    const feeds = { version: 1 as const, feeds: [{ id: 'https://a.example/feed', url: 'https://a.example/feed', title: 'A "quoted" <site>', site: 'https://a.example/', items: [] }] };
    const text = writeOpml(feeds, new Date(Date.UTC(2026, 11, 18)));
    expect(text).toContain('<opml version="2.0">');
    expect(readOpml(text)).toEqual([{ url: 'https://a.example/feed', title: 'A "quoted" <site>' }]);
  });
});
