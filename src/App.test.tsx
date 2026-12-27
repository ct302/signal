import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import App from './App';
import * as services from './services';

jest.mock('./services', () => ({
  ...jest.requireActual('./services'),
  checkAmbiguity: jest.fn(),
  checkDomainProximity: jest.fn(),
  enrichDomainOnSelection: jest.fn(),
  generateAnalogyCore: jest.fn(),
  generateAnalogyEnrichment: jest.fn(),
  generateAnalogyBreak: jest.fn(),
  checkLessonFacts: jest.fn(),
  generateSemanticColorMap: jest.fn(),
  askTutor: jest.fn()
}));

const mocked = services as jest.Mocked<typeof services>;

const core = (topic: string) => ({
  technical_explanation: `${topic} technical text.`,
  analogy_explanation: `${topic} analogy text.`,
  segments: [{ tech: `${topic} tech`, analogy: `${topic} analogy`, narrative: 'story', intuitions: ['one'] }],
  attention_map: { tech: [], analogy: [] }
});

const enrichment = (topic: string) => ({
  concept_map: [{ id: 0, tech_term: `${topic} term`, analogy_term: 'playbook' }],
  context: { header: `${topic} header`, emoji: '*', why: `${topic} why`, real_world: 'use' }
});

// Lets each test decide when a topic's background call finishes
let finishEnrichment: Record<string, () => void>;

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

const search = async (topic: string) => {
  const input = screen.getByPlaceholderText('What do you want to learn about?');
  fireEvent.change(input, { target: { value: topic } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await flush();
};

beforeEach(async () => {
  localStorage.clear();
  Element.prototype.scrollIntoView = jest.fn();
  finishEnrichment = {};
  mocked.checkAmbiguity.mockImplementation(async text => ({ isValid: true, isAmbiguous: false, options: [], corrected: text, emoji: '*' }) as any);
  mocked.checkDomainProximity.mockResolvedValue({ isTooClose: false });
  mocked.enrichDomainOnSelection.mockResolvedValue({ wasEnriched: false } as any);
  mocked.generateAnalogyCore.mockImplementation(async topic => core(topic) as any);
  mocked.generateAnalogyEnrichment.mockImplementation(topic => new Promise(resolve => {
    finishEnrichment[topic] = () => resolve(enrichment(topic) as any);
  }));
  mocked.generateSemanticColorMap.mockResolvedValue(null);
  mocked.generateAnalogyBreak.mockResolvedValue(null);
  mocked.checkLessonFacts.mockImplementation(async (_topic, _level, lesson) => ({ lesson, factCheck: { status: 'checked', corrections: [] } }));

  render(<App />);
  const domainInput = screen.getByPlaceholderText(/e\.g\., NFL/);
  fireEvent.change(domainInput, { target: { value: 'Sailing' } });
  fireEvent.keyDown(domainInput, { key: 'Enter' });
  await flush();
});

test('background results for an old search never land on a newer one', async () => {
  await search('Alpha');
  await search('Beta');

  finishEnrichment.Beta();
  await flush();
  expect(screen.getByText(/Beta why/)).toBeInTheDocument();

  finishEnrichment.Alpha();
  await flush();
  expect(screen.getByText(/Beta why/)).toBeInTheDocument();
  expect(screen.queryByText(/Alpha why/)).not.toBeInTheDocument();
});

test('overlapping searches are both kept in history', async () => {
  await search('Alpha');
  await search('Beta');
  finishEnrichment.Alpha();
  await flush();
  finishEnrichment.Beta();
  await flush();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });

  const saved = JSON.parse(localStorage.getItem('signalHistory') || '[]');
  expect(saved.map((item: any) => item.topic)).toEqual(['Beta', 'Alpha']);
});

test('a new topic closes the study guide built for the previous one', async () => {
  await search('Alpha');
  fireEvent.keyDown(document.body, { key: 'y' });
  expect(screen.getAllByText(/study guide/i).length).toBeGreaterThan(0);
  const before = screen.queryByText(/Alpha technical/);
  expect(before).not.toBeInTheDocument();

  await search('Beta');
  finishEnrichment.Beta();
  await flush();
  expect(screen.getByText(/Beta why/)).toBeInTheDocument(); // hidden while the guide is open
});

test('browser shortcuts do not trigger app shortcuts', async () => {
  const legend = () => screen.queryByText(/keyboard shortcuts/i);
  expect(legend()).not.toBeInTheDocument();
  // Checked one at a time: the shortcut is a toggle, so two presses cancel out
  fireEvent.keyDown(document.body, { key: '?', ctrlKey: true });
  expect(legend()).not.toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: '?', metaKey: true });
  expect(legend()).not.toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: '?' });
  expect(legend()).toBeInTheDocument();
});

test('a new search keeps the selected difficulty level', async () => {
  await search('Alpha');
  fireEvent.click(screen.getAllByText('ELI5')[0]);
  await flush();
  await search('Beta');

  const levels = mocked.generateAnalogyCore.mock.calls.map(([topic, , level]) => [topic, level]);
  expect(levels).toEqual([['Alpha', 50], ['Alpha', 5], ['Beta', 5]]);
});

test('going from ELI5 back to standard keeps the maths in the new explanation', async () => {
  mocked.generateAnalogyCore.mockImplementation(async topic => ({
    ...core(topic),
    technical_explanation: 'Take the limit x → 0 here.'
  }) as any);
  const showsArrow = () => document.body.textContent!.includes('\\to'); // the app writes → as \to

  await search('Alpha');
  fireEvent.keyDown(document.body, { key: 't' });
  await flush();
  expect(showsArrow()).toBe(true);

  fireEvent.click(screen.getAllByText('ELI5')[0]);
  await flush();
  expect(showsArrow()).toBe(false);

  fireEvent.click(screen.getAllByText('ELI50')[0]);
  await flush();
  expect(showsArrow()).toBe(true);
});

test('shows the lesson as it streams in, then the finished version', async () => {
  let emit: (text: string) => void = () => {};
  let finish: () => void = () => {};
  mocked.generateAnalogyCore.mockImplementation((topic, _domain, _level, _enrichment, streaming) => new Promise(resolve => {
    emit = streaming!.onText!;
    finish = () => resolve(core(topic) as any);
  }));

  await search('Alpha');
  act(() => emit('{"technical_explanation": "A live sentence'));
  expect(screen.getByText(/A live sentence/)).toBeInTheDocument();

  finish();
  await flush();
  expect(screen.queryByText(/A live sentence/)).not.toBeInTheDocument();
  expect(document.body.textContent).toContain('Alpha technical');
});

test('leaving a search cancels its stream', async () => {
  const streams: any[] = [];
  mocked.generateAnalogyCore.mockImplementation((_topic, _domain, _level, _enrichment, streaming) => {
    streams.push(streaming);
    return new Promise(() => {});
  });

  await search('Alpha');
  fireEvent.click(screen.getByTitle('Sailing')); // change domain mid-search
  act(() => streams[0].onText('{"technical_explanation": "Too late'));

  expect(streams[0].signal.aborted).toBe(true);
  expect(screen.queryByText(/Too late/)).not.toBeInTheDocument();
});

const breakFor = (topic: string) => ({
  holds: `${topic} holds`,
  breaksWhere: `${topic} breaks here`,
  reality: `${topic} reality`,
  claims: [
    { text: `${topic} fact`, isTrap: false, why: 'it is so' },
    { text: `${topic} trap`, isTrap: true, why: 'it is not so' },
    { text: `${topic} other fact`, isTrap: false, why: 'it is also so' }
  ]
});

test('the learner tries to spot the trap before the answer is shown', async () => {
  mocked.generateAnalogyBreak.mockImplementation(async topic => breakFor(topic));
  await search('Alpha');

  expect(screen.getByText(/Where the Sailing story could fool you/)).toBeInTheDocument();
  expect(screen.queryByText('Alpha reality')).not.toBeInTheDocument();

  fireEvent.click(screen.getByText('Alpha trap'));
  expect(screen.getByText('You caught it.')).toBeInTheDocument();
  expect(screen.getByText('Alpha reality')).toBeInTheDocument();

  // The next lesson asks a fresh question
  await search('Beta');
  expect(screen.getByText('Beta trap')).toBeInTheDocument();
  expect(screen.queryByText('You caught it.')).not.toBeInTheDocument();
  expect(screen.queryByText('Beta reality')).not.toBeInTheDocument();
});

test('a wrong pick and skipping both lead to the explanation', async () => {
  mocked.generateAnalogyBreak.mockImplementation(async topic => breakFor(topic));
  await search('Alpha');
  fireEvent.click(screen.getByText('Alpha fact'));
  expect(screen.getByText(/That one is true/)).toBeInTheDocument();
  expect(screen.getByText('Alpha breaks here')).toBeInTheDocument();

  await search('Beta');
  fireEvent.click(screen.getByText('Just show me'));
  expect(screen.getByText('Beta breaks here')).toBeInTheDocument();
});

test('the lesson shows without waiting for the break, and survives without one', async () => {
  let finishBreak: (value: any) => void = () => {};
  mocked.generateAnalogyBreak.mockImplementation(() => new Promise(resolve => { finishBreak = resolve; }));
  await search('Alpha');
  expect(document.body.textContent).toContain('Alpha technical');
  expect(screen.getByText(/Checking where this analogy/)).toBeInTheDocument();

  finishBreak(null);
  await flush();
  expect(screen.queryByText(/Checking where this analogy/)).not.toBeInTheDocument();
  expect(document.body.textContent).toContain('Alpha technical');
});

test('a late break is saved with its own lesson and never shown on another', async () => {
  const finishBreak: Record<string, () => void> = {};
  mocked.generateAnalogyBreak.mockImplementation(topic => new Promise(resolve => {
    finishBreak[topic] = () => resolve(breakFor(topic));
  }));
  await search('Alpha');
  finishEnrichment.Alpha();
  await flush();
  await search('Beta');
  finishEnrichment.Beta();
  finishBreak.Beta();
  await flush();
  finishBreak.Alpha();
  await flush();

  expect(screen.getByText('Beta trap')).toBeInTheDocument();
  expect(screen.queryByText('Alpha trap')).not.toBeInTheDocument();
  const saved = JSON.parse(localStorage.getItem('signalHistory') || '[]');
  expect(saved.map((item: any) => [item.topic, item.data.analogy_break?.reality]))
    .toEqual([['Beta', 'Beta reality'], ['Alpha', 'Alpha reality']]);
});

test('a corrected statement replaces the wrong one everywhere, and the change is shown', async () => {
  let finishCheck: () => void = () => {};
  mocked.checkLessonFacts.mockImplementation((_topic, _level, lesson) => new Promise(resolve => {
    finishCheck = () => resolve({
      lesson: { ...lesson, technical_explanation: 'Alpha fixed text.' },
      factCheck: { status: 'checked', corrections: [{ before: 'Alpha technical text.', after: 'Alpha fixed text.', why: 'It was wrong' }] }
    });
  }));
  await search('Alpha');
  expect(document.body.textContent).toContain('Alpha technical'); // readable while it's being checked
  expect(screen.getByText(/Checking the facts/)).toBeInTheDocument();
  expect(mocked.generateAnalogyEnrichment).not.toHaveBeenCalled();

  finishCheck();
  await flush();
  expect(screen.getByText(/flagged 1 statement/)).toBeInTheDocument();
  expect(screen.getByText(/It was wrong/)).toBeInTheDocument();
  const words = Array.from(document.querySelectorAll('[id^="word-"]')).map(el => el.textContent);
  expect(words).toContain('fixed');
  expect(words).not.toContain('technical');
  // The other views and the trap question build on the corrected text
  expect(mocked.generateAnalogyEnrichment.mock.calls[0][3].technical_explanation).toBe('Alpha fixed text.');
  expect(mocked.generateAnalogyBreak.mock.calls[0][3].technical_explanation).toBe('Alpha fixed text.');

  finishEnrichment.Alpha();
  await flush();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const [saved] = JSON.parse(localStorage.getItem('signalHistory') || '[]');
  expect(saved.data.technical_explanation).toBe('Alpha fixed text.');
  expect(saved.data.fact_check.corrections).toHaveLength(1);
});

test('a check that fails is admitted, and the lesson carries on', async () => {
  mocked.checkLessonFacts.mockImplementation(async (_topic, _level, lesson) => ({ lesson, factCheck: { status: 'unavailable', corrections: [] } }));
  await search('Alpha');
  expect(screen.getByText(/fact check didn't finish/)).toBeInTheDocument();
  expect(document.body.textContent).toContain('Alpha technical');
});

test('filler words are never emphasized, even when the model lists them in a phrase', async () => {
  mocked.generateAnalogyCore.mockImplementation(async topic => ({
    ...core(topic),
    technical_explanation: 'It is a matrix in a grid.',
    attention_map: { tech: [{ word: 'a matrix', weight: 1 }, { word: 'in a grid', weight: 1 }], analogy: [] }
  }) as any);
  await search('Alpha');
  const bold = Array.from(document.querySelectorAll<HTMLElement>('[id^="word-"]')).filter(el => el.style.fontWeight === '700').map(el => el.textContent);
  expect(bold).toEqual(['matrix', 'grid.']);
});

test('the lesson opens with a few controls and keeps the rest under More', async () => {
  await search('Alpha');
  expect(screen.getByText('Quiz')).toBeInTheDocument();
  expect(screen.queryByText('Graph')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('More'));
  expect(screen.getByText('Graph')).toBeInTheDocument();
  expect(screen.getAllByText('Quiz')).toHaveLength(1);
});
