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
    let previous: number | undefined;
    // The starter's 2.4 s idle loop only bobs by 0.04 units. Keep elapsed
    // animation time intact while drawing fewer frames after the camera move.
    const settleUntil = performance.now() + 1200;
    const draw = (now: number) => {
      const limit = starterIdle && now >= settleUntil ? Math.min(fps, 20) : fps;
      if (previous === undefined || now - previous >= 1000 / limit - 0.5) {
        const delta = previous === undefined ? 0 : Math.min((now - previous) / 1000, 0.1);
        previous = now;
        advance(clock.elapsedTime + delta, true);
      }
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [active, fps, advance, clock, still, starterIdle, size, dpr]);
  return null;
}
