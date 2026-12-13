import { wrapBareLatex } from './text';

test.each([
  'This is not a fixed rule.',
  "We'll see it at 3 pm.",
  'Three times a day, the sum of all parts.',
  'Generate text on land.',
  'Check the root cause at the top.'
])('leaves ordinary English alone: %s', sentence => {
  expect(wrapBareLatex(sentence)).toBe(sentence);
});

test.each([
  ['the term frac{a}{b} here', 'the term $\\frac{a}{b}$ here'],
  ['total sum_{i} x', 'total $\\sum_{i}$ x'],
  ['text{rank} of it', '$\\text{rank}$ of it'],
  ['the angle theta grows', 'the angle $\\theta$ grows'],
  ['so $a times b$ holds', 'so $a \\times b$ holds'],
  ['so $\\alpha$ is not zero', 'so $\\alpha$ is not zero']
])('still restores lost LaTeX: %s', (input, expected) => {
  expect(wrapBareLatex(input)).toBe(expected);
});
