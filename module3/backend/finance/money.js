'use strict';

function scaled(value, places, label = 'decimal') {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,4})?$/.test(value)) {
    throw new RangeError(`${label} must be a non-negative decimal string`);
  }
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > places) throw new RangeError(`${label} allows at most ${places} decimal places`);
  return BigInt(whole + fraction.padEnd(places, '0'));
}

function round(numerator, denominator) {
  if (numerator < 0n || denominator <= 0n) throw new RangeError('Invalid rounding operands');
  return (2n * numerator + denominator) / (2n * denominator);
}

function decimal(value, places = 2) {
  const sign = value < 0n ? '-' : '';
  const digits = String(value < 0n ? -value : value).padStart(places + 1, '0');
  return `${sign}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

function percentage(value) {
  const basisPoints = scaled(value, 2, 'percentage');
  if (basisPoints > 10000n) throw new RangeError('Percentage exceeds 100');
  return basisPoints;
}

const cents = value => scaled(value, 2, 'MYR amount');
module.exports = { cents, decimal, percentage, round, scaled };
