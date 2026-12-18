'use strict';

/**
 * Brings `spot` into view with an outline, the only one on the page, and puts
 * the focus on `target`, a part of it or the row it belongs to.
 */
export function pointAt(spot, target) {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    spot.scrollIntoView({block: 'center', behavior: calm ? 'auto' : 'smooth'});
    if (target.tabIndex < 0) target.setAttribute('tabindex', '-1');
    target.focus({preventScroll: true});
    document.querySelectorAll('.is-pointed-at').forEach((el) => el.classList.remove('is-pointed-at'));
    spot.classList.add('is-pointed-at');
}
