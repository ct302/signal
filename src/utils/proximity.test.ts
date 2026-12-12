import { findDomainCategory, isSameSubject, topicMatchesCategory } from './proximity';

const isTooClose = (topic: string, domain: string) => {
  const category = findDomainCategory(domain);
  return isSameSubject(topic, domain) || (category !== null && topicMatchesCategory(topic, category));
};

test.each([
  ['Population genetics', 'Music'],
  ['Software architecture', 'Military'],
  ['Game theory', 'NFL'],
  ['Steam engines', 'Video Games'],
  ['Walking gait analysis', 'Chess'],
  ['General relativity', 'Military'],
  ['Cartesian coordinates', 'Art'],
  ['Algorithms', 'Go']
])('allows "%s" through the lens of "%s"', (topic, domain) => {
  expect(isTooClose(topic, domain)).toBe(false);
});

test.each([
  ['NFL', 'NFL'],
  ['NFL', '2002 NFL season'],
  ['Basketball', 'NFL'],
  ['French cuisine', 'Cooking'],
  ['Jazz improvisation', 'Music'],
  ['Magnus Carlsen', 'Chess'],
  ['Recipes', 'Cooking']
])('still flags "%s" against "%s"', (topic, domain) => {
  expect(isTooClose(topic, domain)).toBe(true);
});

test('"Video Games" is gaming, not sports', () => {
  expect(findDomainCategory('Video Games')).toBe('gaming');
});

test('non-Latin names are compared exactly and never match everything', () => {
  expect(isSameSubject('微積分', '料理')).toBe(false);
  expect(isSameSubject('料理', '料理')).toBe(true);
});
