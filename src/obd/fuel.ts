/** Petrol use worked out from the air entering the engine, for cars that do not report it directly. */

const PETROL_GRAMS_PER_LITRE = 745;
const AIR_FUEL_RATIO = 14.7;
/** How well the cylinders fill, on average. The fill-up calibration absorbs the error in this guess. */
const VOLUMETRIC_EFFICIENCY = 0.8;

export interface AirInputs {
  rpm?: number;
  mapKpa?: number;
  intakeC?: number;
  mafGrams?: number;
  /** Short plus long fuel trim, in percent. */
  trims?: number;
}

/** Litres per hour, or null when the inputs are missing. The engine size only matters without an air flow sensor. */
export function fuelRate(engineLitres: number | null, input: AirInputs): number | null {
  if (input.rpm === undefined) return null;
  if (input.rpm < 100) return 0;
  let air = input.mafGrams;
  if (air === undefined) {
    if (input.mapKpa === undefined || !engineLitres) return null;
    const kelvin = (input.intakeC ?? 25) + 273.15;
    // Ideal gas: each cylinder fills once every two turns.
    const litresPerSecond = (input.rpm / 120) * engineLitres * VOLUMETRIC_EFFICIENCY;
    air = (input.mapKpa * litresPerSecond * 28.97) / (8.314 * kelvin);
  }
  const fuelGrams = (air / AIR_FUEL_RATIO) * (1 + (input.trims ?? 0) / 100);
  return (fuelGrams * 3600) / PETROL_GRAMS_PER_LITRE;
}
