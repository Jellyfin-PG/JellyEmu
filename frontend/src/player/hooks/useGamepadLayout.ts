import { useLayoutEffect, useRef } from 'react';

/** Reserve a portrait game area above the active touch controls. */
export function useGamepadLayout() {
  const gamepad = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = gamepad.current;
    if (!element) return;
    const update = () => {
      document.documentElement.style.setProperty('--je-game-area-height', `${Math.max(0, element.getBoundingClientRect().top - 8)}px`);
    };
    document.body.classList.add('je-touch-layout');
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      document.body.classList.remove('je-touch-layout');
      document.documentElement.style.removeProperty('--je-game-area-height');
    };
  }, []);
  return gamepad;
}
