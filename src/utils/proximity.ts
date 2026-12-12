import { DOMAIN_CATEGORIES } from '../constants';

/**
 * Category keywords that are also everyday or technical words. They're too weak
 * to decide that a topic belongs to a category: "game theory" isn't sports,
 * "general relativity" isn't military, "rock formation" isn't music.
 */
const AMBIGUOUS_KEYWORDS = new Set([
  // sports
  'player', 'team', 'game', 'score',
  // gaming
  'steam', 'fps', 'twitch',
  // music
  'band', 'genre', 'rock', 'pop', 'classical', 'album',
  // movies
  'film', 'director', 'actor', 'marvel', 'dc', 'streaming',
  // chess
  'bishop', 'knight', 'queen', 'king', 'opening',
  // military
  'general', 'strategy', 'defense',
  // cooking
  'dish', 'flavor'
]);

/** Lowercase, drop punctuation, and ignore plural "s" so "Games" equals "game". */
const normalize = (text: string): string =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(word => (word.length > 3 ? word.replace(/s$/, '') : word))
    .join(' ');

/** True if `phrase` appears in `text` as whole words ("pop" is not in "population"). */
export const containsPhrase = (text: string, phrase: string): boolean => {
  const needle = normalize(phrase);
  return needle !== '' && ` ${normalize(text)} `.includes(` ${needle} `);
};

/** True if the topic and domain name the same thing, or one names the other. */
export const isSameSubject = (topic: string, domain: string): boolean =>
  topic.trim().toLowerCase() === domain.trim().toLowerCase() ||
  containsPhrase(topic, domain) ||
  containsPhrase(domain, topic);

/** Category a domain belongs to. An ambiguous keyword only counts if it's the whole name ("Rock"). */
export const findDomainCategory = (domain: string): string | null => {
  const match = Object.entries(DOMAIN_CATEGORIES).find(([, { keywords }]) =>
    keywords.some(keyword =>
      AMBIGUOUS_KEYWORDS.has(keyword)
        ? normalize(domain) === normalize(keyword)
        : containsPhrase(domain, keyword)
    )
  );
  return match ? match[0] : null;
};

export const topicMatchesCategory = (topic: string, category: string): boolean =>
  DOMAIN_CATEGORIES[category].keywords.some(
    keyword => !AMBIGUOUS_KEYWORDS.has(keyword) && containsPhrase(topic, keyword)
  );
