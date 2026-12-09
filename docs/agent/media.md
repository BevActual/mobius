# Media files

Media plays the person's own films, shows, music, podcasts and audiobooks. The files stay in folders the person
added; you cannot see those folders or add one. What you can read and write is `media/library.json`:

```json
{
  "version": 1,
  "podcasts": [
    {"feed":"https://example.com/feed.xml","title":"A Show","author":"Ann","checked":"2026-12-09T08:00:00.000Z",
     "episodes":[{"id":"guid-1","title":"Episode 1","url":"https://cdn.example.com/1.mp3","published":"2026-12-01T08:00:00.000Z","duration":3723,"file":"p/A Show/2026-12-01 Episode 1.mp3"}]}
  ],
  "places": {"0/Films/Metropolis (1927).mp4": {"at": 1520, "length": 9180, "played": "2026-12-08T21:00:00.000Z"}},
  "playlists": [
    {"name":"Long drive","items":["0/Music/Miles Davis/Kind of Blue/01 So What.mp3","p/A Show/2026-12-01 Episode 1.mp3"]}
  ]
}
```

Every file is named by its **key**: the number of the folder it is in, then its path inside that folder
(`0/Music/…`); a downloaded podcast episode is `p/<show>/<file>`. The keys there are now come with the request, one a
line, as `key | shelf | title | artist | album | year | minutes`. Use them exactly; never make one up.

- **Playlists**: `{"name", "items": [keys]}`, played in order. Make a new name rather than replacing a playlist the
  person made, unless asked. A key may be in several playlists.
- **places** says where each file was left (`at` seconds of `length`; `done` when played to the end). Read it to
  answer "what have I not finished?"; leave it as it is.
- **podcasts** are the shows the person follows. To follow one, add `{"feed": "<https address>", "title", "episodes": []}`;
  Media reads the feed. Never set an episode's `file`.

Keep everything you do not change as it is, and keep the file valid JSON.
