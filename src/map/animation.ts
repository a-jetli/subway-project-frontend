export function progress(elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) {
    return 1;
  }
  return Math.max(0, Math.min(1, elapsedMs / durationMs));
}

export function easeOutCubic(t: number): number {
  const amount = Math.max(0, Math.min(1, t));
  return 1 - (1 - amount) ** 3;
}

export function startAnimation(task: (now: number, elapsedMs: number) => boolean, reducedMotion = false): () => void {
  let frameId = 0;
  let previousTime = performance.now();
  let animationTime = previousTime;
  function frame(now: number) {
    const elapsed = Math.max(0, Math.min(64, now - previousTime));
    previousTime = now;
    animationTime += elapsed;
    const keepRunning = task(animationTime, elapsed);
    if (keepRunning && !reducedMotion) {
      frameId = requestAnimationFrame(frame);
    } else {
      frameId = 0;
    }
  }
  frameId = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(frameId);
}
