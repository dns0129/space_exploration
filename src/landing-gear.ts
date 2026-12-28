// Shared by the survey hull and the local walking scene. The game also runs
// physics without a renderer, so keep this layout independent of mesh creation.
export const LANDING_STRUTS = [[-0.42, 0.15], [0.42, 0.15], [0, -0.4]] as const;
export const PAD_HALF_WIDTH = 0.059;
export const PAD_HALF_LENGTH = 0.077;

// The survey hull spans 1.34656 model units without exhaust or gear.
// A regression checks that the layout matches the built 24 m vehicle.
export const LANDER_METRES_PER_UNIT = 24 / 1.34656;
export const LANDER_FOOT_DROP_M = 0.403 * LANDER_METRES_PER_UNIT;
