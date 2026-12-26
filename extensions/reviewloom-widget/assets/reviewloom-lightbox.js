// Opens review photos in a popup on the page instead of a new tab.
// One listener on the document covers every GrowthLoom widget, including
// photos added after the widget loads its reviews.
(() => {
  if (window.growthLoomLightbox) return;
  window.growthLoomLightbox = true;
  if (typeof HTMLDialogElement !== 'function') return; // Old browsers keep the new-tab link.

  let dialog = null;
  let urls = [];
  let index = 0;
  let opener = null;
  let touchX = null;

  const build = () => {
    dialog = document.createElement('dialog');
    dialog.className = 'rl-lightbox';
    dialog.setAttribute('aria-label', 'Customer review photo');
    dialog.innerHTML =
      '<button type="button" class="rl-lightbox__close" data-rl-close aria-label="Close photo">&times;</button>' +
      '<button type="button" class="rl-lightbox__nav rl-lightbox__nav--prev" data-rl-prev aria-label="Previous photo">&#8249;</button>' +
      '<figure class="rl-lightbox__figure"><img class="rl-lightbox__img" alt=""><figcaption class="rl-lightbox__count" aria-live="polite"></figcaption></figure>' +
      '<button type="button" class="rl-lightbox__nav rl-lightbox__nav--next" data-rl-next aria-label="Next photo">&#8250;</button>';
    document.body.appendChild(dialog);
    dialog.addEventListener('click', (event) => {
      if (event.target.closest('[data-rl-close]') || event.target === dialog) dialog.close();
      else if (event.target.closest('[data-rl-prev]')) show(index - 1);
      else if (event.target.closest('[data-rl-next]')) show(index + 1);
    });
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') { event.preventDefault(); show(index - 1); }
      if (event.key === 'ArrowRight') { event.preventDefault(); show(index + 1); }
    });
    dialog.addEventListener('touchstart', (event) => { touchX = event.touches[0].clientX; }, { passive: true });
    dialog.addEventListener('touchend', (event) => {
      if (touchX === null) return;
      const moved = event.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(moved) > 40) show(index + (moved < 0 ? 1 : -1));
    });
    dialog.addEventListener('close', () => {
      document.documentElement.classList.remove('rl-lightbox-open');
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    });
  };

  const show = (next) => {
    if (!urls.length) return;
    index = (next + urls.length) % urls.length;
    const img = dialog.querySelector('.rl-lightbox__img');
    img.src = urls[index];
    img.alt = `Customer review photo ${index + 1} of ${urls.length}`;
    const several = urls.length > 1;
    dialog.querySelector('.rl-lightbox__count').textContent = several ? `${index + 1} / ${urls.length}` : '';
    dialog.querySelectorAll('[data-rl-prev], [data-rl-next]').forEach((button) => { button.hidden = !several; });
  };

  document.addEventListener('click', (event) => {
    const link = event.target.closest('.rl-photos a');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const links = Array.from(link.closest('.rl-photos').querySelectorAll('a'));
    const found = links.map((item) => item.href).filter((href) => /^https:\/\//i.test(href));
    if (!found.length) return;
    event.preventDefault();
    if (!dialog) build();
    urls = found;
    opener = link;
    show(Math.max(0, links.indexOf(link)));
    document.documentElement.classList.add('rl-lightbox-open');
    dialog.showModal();
    dialog.querySelector('[data-rl-close]').focus({ preventScroll: true });
  });
})();
