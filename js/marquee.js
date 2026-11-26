/**
 * Infinite marquee with drag.
 *
 * - Auto-scrolls to the left; can be dragged in either direction with mouse, touch or trackpad.
 * - One velocity value drives everything: auto speed, drag release and key impulses all ease to the target speed.
 * - Content is cloned until it covers the viewport, then the offset wraps modulo one set — the loop has no seam.
 * - Only `transform` is written; the rAF loop stops when the block is off-screen or fully idle.
 *
 * Markup: <div data-marquee data-speed="45" [data-pause-on-hover]><ul data-marquee-track>…items…</ul></div>
 * Returns a destroy() function that removes every listener, observer and frame request.
 */

const DEFAULT_SPEED = 45;      // px/s, content moves left
const EASE_RATE = 2.5;         // how fast velocity returns to the target (1/s)
const MAX_VELOCITY = 3000;     // px/s
const KEY_IMPULSE = 1100;      // px/s added by an arrow key
const SAMPLE_WINDOW_MS = 100;  // pointer history used to compute release velocity

export function initMarquee(root) {
  const track = root.querySelector('[data-marquee-track]');
  if (!track || !track.children.length) return () => {};

  const originals = [...track.children];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;

  const baseSpeed = Number(root.dataset.speed) || DEFAULT_SPEED;
  const autoSpeed = () => (reducedMotion.matches ? 0 : baseSpeed);

  let clones = [];
  let setWidth = 0;
  let offset = 0;                 // how far the content has moved left
  let velocity = autoSpeed();
  let frameId = 0;
  let lastTime = 0;
  let inView = false;
  let dragging = false;
  let hovered = false;
  let focused = false;
  let pointerId = null;
  let lastPointerX = 0;
  let samples = [];

  const wrap = (value) => (setWidth ? ((value % setWidth) + setWidth) % setWidth : 0);

  function render() {
    const dpr = window.devicePixelRatio || 1;
    // snap to device pixels so text stays sharp while moving
    track.style.transform = `translate3d(${-Math.round(offset * dpr) / dpr}px, 0, 0)`;
  }

  function cloneSet() {
    const fragment = document.createDocumentFragment();
    originals.forEach((item) => {
      const copy = item.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      copy.removeAttribute('id');
      clones.push(copy);
      fragment.append(copy);
    });
    track.append(fragment);
  }

  function build() {
    clones.forEach((node) => node.remove());
    clones = [];

    cloneSet();
    setWidth = clones[0].offsetLeft - originals[0].offsetLeft;
    if (setWidth <= 0) return;

    const extraSets = Math.max(0, Math.ceil(root.clientWidth / setWidth) - 1);
    for (let i = 0; i < extraSets; i += 1) cloneSet();

    offset = wrap(offset);
    render();
  }

  function frame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);   // clamp: no jump after a background tab
    lastTime = now;

    if (!dragging) {
      const target = hovered || focused ? 0 : autoSpeed();
      velocity += (target - velocity) * (1 - Math.exp(-dt * EASE_RATE));
      offset = wrap(offset + velocity * dt);
      render();

      if (target === 0 && Math.abs(velocity) < 0.5) {      // fully idle: stop the loop
        velocity = 0;
        frameId = 0;
        return;
      }
    }
    frameId = requestAnimationFrame(frame);
  }

  function start() {
    if (frameId || !inView) return;
    lastTime = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  function stop() {
    cancelAnimationFrame(frameId);
    frameId = 0;
  }

  /* Pointer drag ----------------------------------------------------------- */
  root.addEventListener('pointerdown', (event) => {
    if (dragging || (event.pointerType === 'mouse' && event.button !== 0)) return;
    dragging = true;
    pointerId = event.pointerId;
    lastPointerX = event.clientX;
    samples = [{ t: event.timeStamp, x: event.clientX }];
    root.setPointerCapture(pointerId);
    root.classList.add('is-dragging');
  }, { signal });

  root.addEventListener('pointermove', (event) => {
    if (!dragging || event.pointerId !== pointerId) return;
    offset = wrap(offset - (event.clientX - lastPointerX));
    lastPointerX = event.clientX;
    render();

    samples.push({ t: event.timeStamp, x: event.clientX });
    while (samples.length > 2 && event.timeStamp - samples[0].t > SAMPLE_WINDOW_MS) samples.shift();
  }, { signal });

  function endDrag(event) {
    if (!dragging || event.pointerId !== pointerId) return;
    dragging = false;
    root.classList.remove('is-dragging');
    if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
    pointerId = null;

    // fling: velocity of the last ~100ms of the gesture (a stale gesture means "just let go")
    const first = samples[0];
    const last = samples[samples.length - 1];
    const span = last.t - first.t;
    const fresh = event.timeStamp - last.t < 80;
    velocity = fresh && span > 0
      ? Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, -((last.x - first.x) / span) * 1000))
      : 0;
    samples = [];
    start();
  }

  root.addEventListener('pointerup', endDrag, { signal });
  root.addEventListener('pointercancel', endDrag, { signal });
  root.addEventListener('dragstart', (event) => event.preventDefault(), { signal });

  /* Hover / focus pause ---------------------------------------------------- */
  const pauseOnHover = root.hasAttribute('data-pause-on-hover');
  root.addEventListener('pointerenter', (event) => {
    if (pauseOnHover && event.pointerType === 'mouse') hovered = true;
  }, { signal });
  root.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    hovered = false;
    start();
  }, { signal });
  root.addEventListener('focusin', () => {
    focused = root.matches(':focus-visible');
  }, { signal });
  root.addEventListener('focusout', () => {
    focused = false;
    start();
  }, { signal });

  /* Trackpad / horizontal wheel ------------------------------------------- */
  root.addEventListener('wheel', (event) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;   // leave vertical page scroll alone
    event.preventDefault();
    offset = wrap(offset + event.deltaX);
    render();
  }, { signal, passive: false });

  /* Keyboard --------------------------------------------------------------- */
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    velocity += event.key === 'ArrowRight' ? KEY_IMPULSE : -KEY_IMPULSE;
    start();
  }, { signal });

  /* Lifecycle -------------------------------------------------------------- */
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) start(); else stop();
  });
  visibility.observe(root);

  let lastWidth = root.clientWidth;
  const resize = new ResizeObserver(() => {
    if (root.clientWidth === lastWidth) return;
    lastWidth = root.clientWidth;
    build();
  });
  resize.observe(root);

  reducedMotion.addEventListener('change', start, { signal });

  build();

  return function destroy() {
    stop();
    visibility.disconnect();
    resize.disconnect();
    lifecycle.abort();
    clones.forEach((node) => node.remove());
    track.style.transform = '';
  };
}