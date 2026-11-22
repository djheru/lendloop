const MAX_TILT_DEGREES = 1.8;
const HASH_MULTIPLIER = 31;
const HASH_BUCKETS = 1000;

/**
 * A small rotation for a hang tag, so a board looks hung by hand. The angle
 * comes from the text, so a tag keeps its angle between renders and between
 * the server and the browser.
 */
export const tiltFor = (seed: string): number => {
  let hash = 0;
  for (const character of seed) {
    hash = (hash * HASH_MULTIPLIER + character.charCodeAt(0)) % HASH_BUCKETS;
  }
  const unit = hash / (HASH_BUCKETS - 1);
  return Number(((unit * 2 - 1) * MAX_TILT_DEGREES).toFixed(2));
};
