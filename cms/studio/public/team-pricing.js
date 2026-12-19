// Volume pricing in whole MXN. The same rate applies to every advisor.
export const tiers = [
  {min:1,max:5,rate:99},
  {min:6,max:10,rate:89},
  {min:11,max:14,rate:84},
  {min:15,max:15,rate:79}
];
export const seats=tiers.at(-1).max;
export function quote(count) {
  const tier=Number.isInteger(count) && tiers.find(t=>count>=t.min && count<=t.max);
  if (!tier) throw new RangeError('Elige entre 1 y 15 asesores.');
  return {count,rate:tier.rate,total:count*tier.rate};
}
