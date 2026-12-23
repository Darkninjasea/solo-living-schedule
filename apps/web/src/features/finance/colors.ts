/** Shares of one whole, largest first: from ice through blue to deep blue, then a quiet grey-blue. */
const SHARES = ['#a6f4ff', '#3fdcff', '#5aa2ff', '#3f7be8', '#7f8ff5', '#54759f'] as const;

export const shareColor = (index: number): string => SHARES[Math.min(index, SHARES.length - 1)]!;
