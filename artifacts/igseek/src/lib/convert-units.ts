// Fixed, exact definitions only. No user-supplied expressions, code, network or filesystem access.
// In base units, value = (input * scale + offset) / denominator.
type Definition = readonly [dimension: string, scale: bigint, offset: bigint, denominator: bigint];
const units = new Map<string, Definition>([
  ["mm",["length",1n,0n,1000n]], ["cm",["length",1n,0n,100n]], ["m",["length",1n,0n,1n]],
  ["km",["length",1000n,0n,1n]], ["in",["length",254n,0n,10000n]],
  ["ft",["length",3048n,0n,10000n]], ["mi",["length",1609344n,0n,1000n]],
  ["mg",["mass",1n,0n,1000000n]], ["g",["mass",1n,0n,1000n]], ["kg",["mass",1n,0n,1n]],
  ["t",["mass",1000n,0n,1n]], ["lb",["mass",45359237n,0n,100000000n]],
  ["ms",["time",1n,0n,1000n]], ["s",["time",1n,0n,1n]], ["min",["time",60n,0n,1n]], ["h",["time",3600n,0n,1n]],
  ["m/s",["speed",1n,0n,1n]], ["km/h",["speed",5n,0n,18n]], ["mph",["speed",1397n,0n,3125n]],
  ["Hz",["frequency",1n,0n,1n]], ["kHz",["frequency",1000n,0n,1n]],
  ["MHz",["frequency",1000000n,0n,1n]], ["GHz",["frequency",1000000000n,0n,1n]],
  ["K",["temperature",1n,0n,1n]], ["°C",["temperature",100n,27315n,100n]],
  ["°F",["temperature",500n,229835n,900n]],
]);
const decimalPattern = "^[+-]?(?:[0-9]{1,15}(?:\\.[0-9]{1,12})?|\\.[0-9]{1,12})$";
const decimal = new RegExp(decimalPattern);
const unitArg = {type:"string", enum:[...units.keys()]};
export const CONVERT_UNITS_TOOL = {
  type: "function" as const,
  function: {
    name: "convert_units",
    description: "Convert a decimal quantity between supported units of the same dimension: length, mass, time, speed, frequency or absolute temperature. For example 72 km/h to m/s. Exact rational arithmetic; result includes the exact fraction and a decimal rounded only at the end. Use °C, °F and K only for absolute temperatures, not temperature differences. No exchange rates or formula evaluation.",
    parameters: {type:"object",additionalProperties:false,properties:{
      value:{type:"string",pattern:decimalPattern,maxLength:29,description:"Signed decimal string, up to 15 integer and 12 fractional digits; use a period, no scientific notation."},
      from:unitArg,to:unitArg,decimal_places:{type:"integer",minimum:0,maximum:12,description:"Maximum decimal places in displayed result; default 6. Ties round away from zero."},
    },required:["value","from","to"]},
  },
};

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  while (b !== 0n) [x,b] = [b,x%b];
  return x;
}

export function runConvertUnits(raw: unknown) {
  const err = (error: string) => ({ok:false as const,error});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return err("Expected a unit conversion object.");
  const a = raw as Record<string,unknown>;
  if (Object.keys(a).some(k=>!["value","from","to","decimal_places"].includes(k))) return err("Unsupported conversion field.");
  if(typeof a.value !== "string" || a.value.length > 29 || !decimal.test(a.value) || a.value.trim() !== a.value)
    return err("value must be a decimal string with at most 15 integer and 12 fractional digits; scientific notation is not accepted.");
  if (typeof a.from !== "string" || typeof a.to !== "string") return err("Specify both source and target units.");
  const from = units.get(a.from), to = units.get(a.to);
  if (!from || !to) return err("Unsupported unit; use an exact symbol listed in the tool schema.");
  if (from[0] !== to[0]) return err("Source and target units have different dimensions.");
  const places = a.decimal_places === undefined ? 6 : a.decimal_places;
  if (typeof places !== "number" || !Number.isInteger(places) || places < 0 || places > 12)
    return err("decimal_places must be a whole number from 0 to 12.");

  const [whole, fraction = ""] = a.value.replace(/^[+-]/,"").split(".");
  const scale = 10n ** BigInt(fraction.length);
  const input = BigInt((whole || "0") + fraction) * (a.value[0] === "-" ? -1n : 1n);
  const baseNum = input*from[1] + from[2]*scale, baseDen = scale*from[3];
  if (from[0] === "temperature" && baseNum < 0n) return err("Absolute temperature cannot be below 0 K.");
  let num = baseNum*to[3] - baseDen*to[2], den = baseDen*to[1];
  const common = gcd(num,den); num /= common; den /= common;
  const magnitude = (num < 0n ? -num : num) * (10n ** BigInt(places));
  const remainder = magnitude % den;
  const nearest = magnitude / den + (2n * remainder >= den ? 1n : 0n);
  const digits = nearest.toString().padStart(places + 1,"0");
  const decimals = places ? digits.slice(-places).replace(/0+$/,"") : "";
  const result = (num < 0n && nearest !== 0n ? "-" : "") + (places ? digits.slice(0,-places) : digits) + (decimals ? "."+decimals : "");
  return {ok:true as const, dimension:from[0], input_value:a.value, from:a.from, to:a.to, value:result,
    exact_fraction:num+"/"+den, rounded:remainder !== 0n, decimal_places:places};
}
