// Geometry and interaction thresholds for SONORA's draggable vinyl tonearm.
export const PARKED_NEEDLE_ANGLE = 90;
export const ACTIVE_NEEDLE_ANGLE = 109;

export function stylusOnRecord(angle) {
  const bounded = Math.max(78, Math.min(131, Number(angle) || PARKED_NEEDLE_ANGLE));
  const radians = (bounded - 106) * Math.PI / 180;
  const x = 510 - 100 * Math.cos(radians) - 340 * Math.sin(radians);
  const y = 115 - 100 * Math.sin(radians) + 340 * Math.cos(radians);
  const radius = Math.hypot(x - 258, y - 298);
  // The playable groove sits between the outer rim and the centre label.
  return radius >= 94 && radius <= 219;
}
