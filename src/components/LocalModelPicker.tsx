import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Loader2, RefreshCw } from 'lucide-react';
import { OllamaConnection, OllamaModel } from '../types';
import { DEFAULT_OLLAMA_ENDPOINT } from '../constants';
import { canWriteText, connectToOllama, isCloudModel, isTooSmall, pickDefaultModel } from '../services';

const RETRY_MS = 3000;

type Platform = 'Windows' | 'Mac' | 'Linux';

const detectPlatform = (): Platform => {
  const agent = navigator.userAgent;
  if (/Mac/i.test(agent)) return 'Mac';
  return /Windows/i.test(agent) ? 'Windows' : 'Linux';
};

// Ollama only answers websites it has been told to trust
const allowSite: Record<Platform, { open: string; command: (site: string) => string; restart: string }> = {
  Windows: {
    open: 'Open PowerShell from the Start menu, paste this and press Enter:',
    command: site => `setx OLLAMA_ORIGINS "${site}"`,
    restart: 'Right-click the Ollama icon near the clock and choose Quit. Then open Ollama again from the Start menu.'
  },
  Mac: {
    open: 'Open Terminal, paste this and press Enter:',
    command: site => `launchctl setenv OLLAMA_ORIGINS "${site}"`,
    restart: 'Quit Ollama from the menu bar, then open it again. You will need to repeat this after restarting your Mac.'
  },
  Linux: {
    open: 'Open a terminal, paste this and press Enter:',
    command: site => `sudo mkdir -p /etc/systemd/system/ollama.service.d && printf '[Service]\\nEnvironment="OLLAMA_ORIGINS=${site}"\\n' | sudo tee /etc/systemd/system/ollama.service.d/signal.conf && sudo systemctl daemon-reload && sudo systemctl restart ollama`,
    restart: 'The command restarts Ollama for you.'
  }
};

const describeModel = (model: OllamaModel): string => {
  if (isCloudModel(model.name)) return "Runs on Ollama's servers, not this computer";
  const size = model.size >= 1e9 ? `${(model.size / 1e9).toFixed(1)} GB` : `${Math.round(model.size / 1e6)} MB`;
  return isTooSmall(model) ? `${size} · too small for good lessons` : size;
};

interface LocalModelPickerProps {
  endpoint: string;
  model: string;
  isDarkMode: boolean;
  onEndpointChange: (endpoint: string) => void;
  onModelChange: (model: string) => void;
}

/** Connects to Ollama, explains how to fix it when that fails, and lists the user's models. */
export const LocalModelPicker: React.FC<LocalModelPickerProps> = ({
  endpoint,
  model,
  isDarkMode,
  onEndpointChange,
  onModelChange
}) => {
  const [connection, setConnection] = useState<OllamaConnection | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const [isCopied, setIsCopied] = useState(false);
  const [showAddress, setShowAddress] = useState(endpoint !== DEFAULT_OLLAMA_ENDPOINT);

  const selectedRef = useRef(model);
  selectedRef.current = model;
  const onModelChangeRef = useRef(onModelChange);
  onModelChangeRef.current = onModelChange;
  const checkIdRef = useRef(0);

  const check = useCallback(async () => {
    const checkId = ++checkIdRef.current;
    setIsChecking(true);
    const result = await connectToOllama(endpoint);
    if (checkId !== checkIdRef.current) return; // closed, or a newer check has started
    setConnection(result);
    setIsChecking(false);

    if (result.status !== 'ready') return;
    const usable = result.models.filter(canWriteText);
    if (!usable.some(m => m.name === selectedRef.current)) onModelChangeRef.current(pickDefaultModel(usable));
  }, [endpoint]);

  // Check on open, and again shortly after the address stops changing
  useEffect(() => {
    const timer = setTimeout(check, 300);
    return () => {
      clearTimeout(timer);
      checkIdRef.current++;
    };
  }, [check]);

  // Keep looking while the user fixes it, so the list appears by itself
  const status = connection?.status;
  useEffect(() => {
    if (isChecking || !status || status === 'ready') return;
    const timer = setTimeout(check, RETRY_MS);
    return () => clearTimeout(timer);
  }, [status, isChecking, check]);

  const usable = (connection?.models || []).filter(canWriteText);
  const hiddenCount = (connection?.models.length || 0) - usable.length;
  const site = window.location.origin;
  const steps = allowSite[platform];
  const command = steps.command(site);

  const strong = isDarkMode ? 'text-white' : 'text-neutral-800';
  const muted = isDarkMode ? 'text-neutral-400' : 'text-neutral-600';
  const link = `underline ${isDarkMode ? 'text-blue-400' : 'text-blue-600'}`;
  const problem = `rounded-xl border p-4 space-y-3 text-sm ${
    isDarkMode ? 'border-amber-700 bg-amber-900/20 text-neutral-200' : 'border-amber-300 bg-amber-50 text-neutral-800'
  }`;
  const codeBox = `block p-3 rounded-lg text-xs font-mono break-all select-all ${
    isDarkMode ? 'bg-neutral-900 text-neutral-200' : 'bg-white border border-neutral-200 text-neutral-800'
  }`;

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch {
      // The command can still be selected by hand
    }
  };

  const waiting = (
    <p className={`flex items-center gap-2 text-xs ${muted}`}>
      <Loader2 size={12} className="animate-spin" /> Checking every few seconds. Your models will appear here.
    </p>
  );

  return (
    <div className="space-y-4">
      <div aria-live="polite">
        {!connection && (
          <p className={`flex items-center gap-2 text-sm ${muted}`}>
            <Loader2 size={14} className="animate-spin" />
            Looking for Ollama on this device. If your browser asks for permission, choose Allow.
          </p>
        )}

        {status === 'blocked' && (
          <div className={problem}>
            <p className="font-semibold">Ollama is running, but it doesn't trust this site yet.</p>
            <div className="flex gap-1" role="group" aria-label="Your computer">
              {(Object.keys(allowSite) as Platform[]).map(name => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={platform === name}
                  onClick={() => setPlatform(name)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                    platform === name
                      ? 'bg-blue-600 text-white'
                      : (isDarkMode ? 'bg-neutral-700 text-neutral-300' : 'bg-white border border-neutral-200 text-neutral-600')
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                {steps.open}
                <code className={`mt-2 ${codeBox}`}>{command}</code>
                <button type="button" onClick={copyCommand} className={`mt-2 inline-flex items-center gap-1 text-xs font-medium ${link}`}>
                  {isCopied ? <Check size={12} /> : <Copy size={12} />} {isCopied ? 'Copied' : 'Copy command'}
                </button>
              </li>
              <li>{steps.restart}</li>
            </ol>
            <p className={`text-xs ${muted}`}>
              Already allow other sites? This replaces that list, so add them inside the quotes, separated by commas.
            </p>
            {waiting}
          </div>
        )}

        {status === 'denied' && (
          <div className={problem}>
            <p className="font-semibold">Your browser is stopping this site from reaching Ollama.</p>
            <p>Click the icon to the left of the web address, open the site's permissions, and allow access to apps on this device or the local network. Then reload the page.</p>
          </div>
        )}

        {status === 'offline' && (
          <div className={problem}>
            <p className="font-semibold">Can't find Ollama on this device.</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Installed? Open the Ollama app.</li>
              <li>Not installed? <a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer" className={link}>Download Ollama</a>.</li>
              <li>On a phone, or in Safari? Use Chrome, Edge or Firefox on the computer that runs Ollama.</li>
            </ul>
            {waiting}
          </div>
        )}

        {status === 'ready' && usable.length === 0 && (
          <div className={problem}>
            <p className="font-semibold">Ollama is connected, but it has no models that can write lessons.</p>
            <p>Open a terminal and run this, or choose one from <a href="https://ollama.com/library" target="_blank" rel="noopener noreferrer" className={link}>Ollama's library</a>:</p>
            <code className={codeBox}>ollama pull gemma4:12b</code>
            <button type="button" onClick={check} className={`text-xs font-medium ${link}`}>Check again</button>
          </div>
        )}
      </div>

      {status === 'ready' && usable.length > 0 && (
        <fieldset>
          <div className="flex items-center justify-between mb-2">
            <legend className={`text-sm font-medium ${strong}`}>Choose a model</legend>
            <button
              type="button"
              onClick={check}
              disabled={isChecking}
              className={`inline-flex items-center gap-1 text-xs ${muted}`}
            >
              <RefreshCw size={12} className={isChecking ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto p-0.5">
            {usable.map(option => (
              <label
                key={option.name}
                className={`flex items-center gap-3 min-h-touch px-3 py-2 rounded-xl border cursor-pointer ${
                  option.name === model
                    ? (isDarkMode ? 'border-blue-400 bg-blue-900/30' : 'border-blue-500 bg-blue-50')
                    : (isDarkMode ? 'border-neutral-600 hover:border-neutral-400' : 'border-neutral-200 hover:border-neutral-400')
                }`}
              >
                <input
                  type="radio"
                  name="local-model"
                  value={option.name}
                  checked={option.name === model}
                  onChange={() => onModelChange(option.name)}
                  className="accent-blue-600"
                />
                <span className="min-w-0">
                  <span className={`block text-sm font-medium truncate ${strong}`}>{option.name}</span>
                  <span className={`block text-xs ${muted}`}>{describeModel(option)}</span>
                </span>
              </label>
            ))}
          </div>
          <p className={`mt-2 text-xs ${muted}`}>
            {hiddenCount > 0 && `${hiddenCount} other ${hiddenCount === 1 ? "model isn't" : "models aren't"} shown because ${hiddenCount === 1 ? "it can't" : "they can't"} write text. `}
            Bigger models write better lessons but take longer. Local models can't search the web, so double-check names and dates.
          </p>
        </fieldset>
      )}

      <div>
        <button
          type="button"
          onClick={() => setShowAddress(!showAddress)}
          aria-expanded={showAddress}
          className={`flex items-center gap-1 text-xs font-medium ${muted}`}
        >
          {showAddress ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Ollama address
        </button>
        {showAddress && (
          <input
            type="text"
            aria-label="Ollama address"
            value={endpoint}
            onChange={e => onEndpointChange(e.target.value)}
            placeholder={DEFAULT_OLLAMA_ENDPOINT}
            className={`mt-2 w-full px-3 py-2 rounded-lg border text-sm font-mono ${
              isDarkMode
                ? 'bg-neutral-700 border-neutral-600 text-white placeholder-neutral-500'
                : 'bg-white border-neutral-200 text-neutral-800 placeholder-neutral-400'
            }`}
          />
        )}
      </div>
    </div>
  );
};
