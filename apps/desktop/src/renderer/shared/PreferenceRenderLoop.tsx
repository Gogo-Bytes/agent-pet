import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

/** One per Canvas, which must use frameloop="never". Limits actual drawing and mixer advancement. */
export function PreferenceRenderLoop({ active, fps, still = false, starterIdle = false }: {
  active: boolean; fps: number; still?: boolean; starterIdle?: boolean;
}) {
  const advance = useThree(state => state.advance);
  const clock = useThree(state => state.clock);
  // Resize redraws a static canvas and gives a moving camera time to settle.
  const size = useThree(state => still || starterIdle ? state.size : null);
  const dpr = useThree(state => still ? state.viewport.dpr : null);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let wake = 0;
    let previous: number | undefined;
    // The starter moves only a few pixels over 1.2 s at its default desktop size.
    // Keep the higher idle rate for larger windows and the management scene.
    const idleFps = size && size.width <= 160 ? 12 : 20;
    const settleUntil = performance.now() + 1200;
    const requestFrame = () => { frame = requestAnimationFrame(draw); };
    const draw = (now: number) => {
      const idle = starterIdle && now >= settleUntil;
      const interval = 1000 / (idle ? Math.min(fps, idleFps) : fps);
      if (previous === undefined || now - previous >= interval - 0.5) {
        const delta = previous === undefined ? 0 : Math.min((now - previous) / 1000, 0.1);
        previous = now;
        advance(clock.elapsedTime + delta, true);
      }
      if (still) return;
      // Wake one 60 Hz refresh early so the next draw still lands on a display frame.
      const delay = idle ? previous + interval - performance.now() - 1000 / 60 : 0;
      if (delay > 0) wake = window.setTimeout(requestFrame, delay);
      else requestFrame();
    };
    requestFrame();
    return () => { window.clearTimeout(wake); cancelAnimationFrame(frame); };
  }, [active, fps, advance, clock, still, starterIdle, size, dpr]);
  return null;
}
