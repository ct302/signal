// Ways a model starts a paragraph that is about its work, not part of the story
const ASIDE = /^(?:I(?:['’]ll| will|['’]ve found) |Let me\b|Here(?:['’]s| is)\b.*\bstory\b|(?:These|The) (?:web )?search(?:es)?\b|Note:|Sources?:)/i;

const isTitleOrRule = (paragraph: string): boolean =>
  /^(?:#{1,6}\s.*|\*\*[^*\n]+\*\*|[-*_]{3,})$/.test(paragraph);

/**
 * Just the story from a model's reply. A model that searches the web first tends to
 * narrate the search ("I'll look up the facts first"), add a title, and sign off with a note.
 */
export const extractStory = (reply: string): string => {
  // The last opening tag, in case the model mentions the tags while planning
  const start = reply.toLowerCase().lastIndexOf('<story>');
  const story = (start === -1 ? reply : reply.slice(start + '<story>'.length)).split(/<\/story>/i)[0];

  const paragraphs = story.split(/\n\s*\n/).map(p => p.trim()).filter(p => p && !isTitleOrRule(p));
  const isAside = (paragraph: string) => ASIDE.test(paragraph.replace(/^[*_("]+/, ''));
  while (paragraphs.length > 1 && isAside(paragraphs[0])) paragraphs.shift();
  while (paragraphs.length > 1 && isAside(paragraphs[paragraphs.length - 1])) paragraphs.pop();

  const text = paragraphs.join('\n\n').replace(/\*\*/g, '').replace(/^Story:\s*/i, '').trim();
  // Quotes around the whole story, not a story that opens or closes with someone speaking
  return /^"[^"]*"$/.test(text) ? text.slice(1, -1) : text;
};
