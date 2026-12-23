import type { Transition, Variants } from "motion/react";

/** Motion tokens — one language for the whole app. */
export const ease = {
  out: [0.22, 1, 0.36, 1] as [number, number, number, number],
  inOut: [0.65, 0, 0.35, 1] as [number, number, number, number],
};

export const dur = { fast: 0.12, base: 0.18, slow: 0.28 };

export const spring: Transition = { type: "spring", stiffness: 520, damping: 40, mass: 0.9 };
export const springSoft: Transition = { type: "spring", stiffness: 380, damping: 36, mass: 0.9 };
export const tween: Transition = { duration: dur.base, ease: ease.out };

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: dur.slow, ease: ease.out } },
  exit: { opacity: 0, y: 4, transition: { duration: dur.fast } },
};

export const popover: Variants = {
  hidden: { opacity: 0, scale: 0.97, y: -4 },
  show: { opacity: 1, scale: 1, y: 0, transition: { duration: dur.base, ease: ease.out } },
  exit: { opacity: 0, scale: 0.98, transition: { duration: dur.fast } },
};

export const stagger = (delay = 0.03): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: delay, delayChildren: 0.02 } },
});

export const pageVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: ease.out } },
  exit: { opacity: 0, transition: { duration: 0.1 } },
};
