import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFileText } from '../src/lib/parse.js';

const rows = (separator) => Array.from({ length: 12 }, (_, i) => `${(i * 0.05).toFixed(2)}${separator}${(i * 1e-6).toExponential(3)}`).join('\n');
const check = (text) => {
  const { time, amplitude } = parseFileText(text);
  assert.equal(time.length, 12);
  assert.ok(Math.abs(time[11] - 0.55) < 1e-12 && Math.abs(amplitude[11] - 11e-6) < 1e-12);
};

test('comma, tab, semicolon and space separated files', () => { for (const s of [',', '\t', ';', '  ']) check(rows(s)); });
test('header and comment lines are skipped', () => {
  check(`time,amplitude\n${rows(',')}`);
  check(`Time (ps)  E (V)\n${rows('  ')}`);
  check(`# sample: Ni/Pt\n# time constant 100 ms\n${rows('\t')}`);
});
test('Windows line endings', () => check(rows('\t').replace(/\n/g, '\r\n')));

test('a missing amplitude is skipped, not read as zero', () => {
  const { time, amplitude } = parseFileText('0.00,1e-6\n0.05,\n0.10,3e-6\n0.15;\n0.20,4e-6');
  assert.deepEqual(time, [0, 0.1, 0.2]);
  assert.deepEqual(amplitude, [1e-6, 3e-6, 4e-6]);
});

test('a trailing separator does not cost the first row', () => check(rows(',').split('\n').map((l) => `${l},`).join('\n')));

test('files that run backwards in time are put in order', () => check(rows(',').split('\n').reverse().join('\n')));
