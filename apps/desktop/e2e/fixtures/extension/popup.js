// Tells the test which tab the popup sees as active, the way a password manager asks before it fills a page: it reports
// to the test's own server, found from any web page among the open tabs.
(async () => {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  const all = await chrome.tabs.query({});
  const web = all.find((t) => (t.url || '').startsWith('http://127.0.0.1'));
  const answer = `active=${encodeURIComponent(active ? active.url || '' : 'none')}&tabs=${all.length}`;
  document.getElementById('answer').textContent = answer;
  if (web) await fetch(new URL(`/extension-report?${answer}`, web.url));
})();
