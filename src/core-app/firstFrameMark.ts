// Keep this entry before the bench module so the first rAF is scheduled early.
requestAnimationFrame(() => performance.mark('flame-core:bench:first-frame'));
