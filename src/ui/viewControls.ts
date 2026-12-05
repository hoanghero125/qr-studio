import type { Mount } from '../app/store';

export const mountViewControls: Mount = (root, { store }) => {
  const top = root.querySelector<HTMLElement>('#view-top');
  const flat = root.querySelector<HTMLElement>('#view-flat');
  const stage = document.getElementById('stage');
  if (!top || !flat) throw new Error('Missing the view toggles');

  const toggleTop = () => store.set({ view: store.get().view === 'top' ? 'orbit' : 'top' });
  const sync = () => {
    const { view, mode } = store.get();
    top.setAttribute('aria-pressed', String(view === 'top'));
    flat.setAttribute('aria-pressed', String(mode === 'flat'));
  };

  top.addEventListener('click', toggleTop);
  stage?.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 't' || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    toggleTop();
  });
  store.subscribe(sync);
  sync();
};
