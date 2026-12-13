import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Settings } from './Settings';
import * as services from '../services';

jest.mock('../services', () => ({
  ...jest.requireActual('../services'),
  connectToOllama: jest.fn(),
  warmUpOllama: jest.fn()
}));
const mocked = services as jest.Mocked<typeof services>;

const models = [
  { name: 'bonsai-2:9b', size: 3.2e9, capabilities: ['completion'] },
  { name: 'gemma4:12b', size: 8e9, capabilities: ['completion'] },
  { name: 'embeddinggemma-2:740m', size: 1.2e9, capabilities: ['embedding'] }
];
const saved = () => JSON.parse(localStorage.getItem('signalProviderConfig') || 'null');
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  mocked.connectToOllama.mockReset();
});
afterEach(() => jest.useRealTimers());

const openLocal = async () => {
  render(<Settings isDarkMode={false} />);
  fireEvent.click(screen.getByTitle('Settings'));
  fireEvent.click(screen.getByText('This computer'));
  await wait(400);
};

test('lists installed models, and saves the one picked', async () => {
  mocked.connectToOllama.mockResolvedValue({ status: 'ready', models });
  await openLocal();

  expect(screen.getByRole('radio', { name: /gemma4/ })).toBeChecked();
  expect(screen.queryByText(/embeddinggemma/)).not.toBeInTheDocument();
  expect(screen.getByText(/1 other model isn't shown/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('radio', { name: /bonsai/ }));
  fireEvent.click(screen.getByText('Use this model'));
  expect(saved()).toMatchObject({ provider: 'ollama', model: 'bonsai-2:9b' });
  expect(mocked.warmUpOllama).toHaveBeenCalled();
});

test('shows the exact fix when Ollama refuses the site, then finds the models by itself', async () => {
  mocked.connectToOllama.mockResolvedValue({ status: 'blocked', models: [] });
  await openLocal();
  fireEvent.click(screen.getByText('Windows'));
  expect(screen.getByText('setx OLLAMA_ORIGINS "http://localhost"')).toBeInTheDocument();
  expect(screen.getByText('Save Settings')).toBeDisabled();

  mocked.connectToOllama.mockResolvedValue({ status: 'ready', models });
  await wait(3100);
  expect(screen.getByRole('radio', { name: /gemma4/ })).toBeChecked();
});

test('switching to local and back keeps the cloud setup', async () => {
  localStorage.setItem('signalProviderConfig', JSON.stringify({ provider: 'cloud', apiKey: 'key', model: 'my/cloud-model' }));
  mocked.connectToOllama.mockResolvedValue({ status: 'ready', models });
  await openLocal();
  fireEvent.click(screen.getByText('Use this model'));
  await wait(700);

  fireEvent.click(screen.getByTitle('Settings'));
  fireEvent.click(screen.getByText('Cloud'));
  expect(screen.getByDisplayValue('my/cloud-model')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Save Settings'));
  expect(saved()).toMatchObject({ provider: 'cloud', apiKey: 'key', model: 'my/cloud-model', otherModel: 'gemma4:12b' });
});
