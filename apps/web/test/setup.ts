// Runs before every dashboard component test (see vitest.config.ts, project "web").
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { MotionGlobalConfig } from 'motion/react';
import { configure } from '@testing-library/react';

// The first render of a file compiles and draws a whole page, which can take more than Testing
// Library's one second on a busy computer (TR-016). A wait still ends as soon as it is met.
configure({ asyncUtilTimeout: 5_000 });

// Animations finish at once in tests (Animate UI primitives run on Motion).
MotionGlobalConfig.skipAnimations = true;

// jsdom lacks a few browser APIs that Radix primitives (Select, Dialog, Tooltip) call.
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
// Motion checks SVG paths (animated checkmarks) against SVGGeometryElement, which jsdom lacks.
if (!('SVGGeometryElement' in globalThis)) {
  (globalThis as Record<string, unknown>).SVGGeometryElement = class extends SVGElement {};
}
// The Web Animations API (menu and tab motion); jsdom has none, so each animation ends at once.
if (!Element.prototype.animate) {
  Element.prototype.animate = function () {
    const animation = {
      finished: Promise.resolve(),
      ready: Promise.resolve(),
      playState: 'finished',
      currentTime: 0,
      effect: null,
      onfinish: null as null | (() => void),
      oncancel: null,
      cancel() {},
      finish() {},
      play() {},
      pause() {},
      reverse() {},
      commitStyles() {},
      persist() {},
      updatePlaybackRate() {},
      addEventListener() {},
      removeEventListener() {},
    };
    queueMicrotask(() => animation.onfinish?.());
    return animation as unknown as Animation;
  };
}
if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => [];
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
