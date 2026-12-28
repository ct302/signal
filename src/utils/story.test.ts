import { extractStory } from './story';

test('keeps only what is inside the story tags', () => {
  const reply = "I'll run the searches first.The results are mixed.\n\n<story>\n**The Comeback**\n\nThe Giants lead.\n\nThe 49ers win.\n</story>\n\n*Note: drawn from search results.*";
  expect(extractStory(reply)).toBe('The Giants lead.\n\nThe 49ers win.');
});

test('a story cut off before its closing tag is still shown', () => {
  expect(extractStory('Planning.<story>The Giants lead')).toBe('The Giants lead');
});

test('without tags, drops planning, title, rules and closing note', () => {
  const reply = "I'll run the searches to ground the story.The searches turned up facts.\n\n**The Comeback at Candlestick**\n\nOn a cold Sunday, the Giants lead.\n\n---\n\n*Note: The search results were focused on 2002.*";
  expect(extractStory(reply)).toBe('On a cold Sunday, the Giants lead.');
});

test('leaves an ordinary story alone', () => {
  const story = 'In 1998, Jordan steals the ball.\n\n"I want it," he says. He scores.';
  expect(extractStory(story)).toBe(story);
});
