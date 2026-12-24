/* An app's page: its film plays while it can be seen, and Music's song when it is asked for. Without this, the film shows its first picture. */
const film = document.querySelector('.film video');
if (film) {
  const button = document.querySelector('.film-play');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let stopped = still.matches;
  const label = () => { button.classList.toggle('on', !film.paused); button.textContent = film.paused ? 'Play' : 'Pause'; button.setAttribute('aria-label', button.textContent); };
  film.addEventListener('play', label);
  film.addEventListener('pause', label);
  button.addEventListener('click', () => { stopped = !film.paused; if (stopped) film.pause(); else film.play().catch(label); });
  new IntersectionObserver(([seen]) => {
    if (!seen.isIntersecting) film.pause(); else if (!stopped) film.play().catch(label);
  }, { threshold: .35 }).observe(film);
}

const listen = document.querySelector('.listen[data-song]');
if (listen) {
  let song = null;
  const label = () => { listen.textContent = song.paused ? 'Listen' : 'Pause'; listen.classList.toggle('on', !song.paused); };
  listen.addEventListener('click', () => {
    if (!song) {
      song = new Audio(listen.dataset.song);
      song.volume = .8;
      ['play', 'pause', 'ended', 'error'].forEach((e) => song.addEventListener(e, label));
    }
    if (song.paused) song.play().catch(label); else song.pause();
  });
}
