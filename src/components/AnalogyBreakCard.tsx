import React, { useState } from 'react';
import { Check, Loader2, TriangleAlert } from 'lucide-react';
import { AnalogyBreak } from '../types';

interface AnalogyBreakCardProps {
  analogyBreak: AnalogyBreak | null; // null while it's still being worked out
  domain: string;
  domainEmoji: string;
  isDarkMode: boolean;
}

/**
 * Shows where the lesson's analogy stops being true. The learner tries to spot
 * the trap first, because catching it yourself sticks better than being told.
 */
export const AnalogyBreakCard: React.FC<AnalogyBreakCardProps> = ({
  analogyBreak,
  domain,
  domainEmoji,
  isDarkMode
}) => {
  const [picked, setPicked] = useState<number | null>(null);
  const [isSkipped, setIsSkipped] = useState(false);

  const muted = isDarkMode ? 'text-neutral-400' : 'text-neutral-600';
  const body = isDarkMode ? 'text-neutral-200' : 'text-neutral-800';
  const shell = `signal-font rounded-2xl border p-5 md:p-6 my-3 ${
    isDarkMode ? 'bg-neutral-800 border-neutral-700' : 'bg-white border-neutral-200'
  }`;

  if (!analogyBreak) {
    return (
      <div className={`${shell} flex items-center gap-2 text-sm ${muted}`} role="status">
        <Loader2 className="animate-spin" size={14} />
        <span>Checking where this analogy stops being true...</span>
      </div>
    );
  }

  const { claims, holds, breaksWhere, reality } = analogyBreak;
  const isRevealed = isSkipped || picked !== null;
  const verdict = picked === null
    ? "Here's the trap."
    : claims[picked].isTrap ? 'You caught it.' : "That one is true. Here's the trap.";

  const explanation = [
    { label: 'What the story gets right', text: holds },
    { label: 'Where it breaks', text: breaksWhere },
    { label: 'What really happens', text: reality }
  ];

  return (
    <section className={shell} aria-labelledby="analogy-break-title">
      <h3 id="analogy-break-title" className={`text-lg font-bold ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>
        {domainEmoji} Where the {domain} story could fool you
      </h3>
      <p className={`mt-1 text-sm ${muted}`}>
        {claims.length > 2 ? 'Two of these are true.' : 'One of these is true.'} The other is a trap the analogy sets. Which one is the trap?
      </p>

      <ul className="mt-4 space-y-2">
        {claims.map((claim, i) => {
          const revealedStyle = claim.isTrap
            ? (isDarkMode ? 'border-amber-500 bg-amber-900/20' : 'border-amber-500 bg-amber-50')
            : (isDarkMode ? 'border-neutral-700' : 'border-neutral-200');
          return (
            <li key={claim.text}>
              {isRevealed ? (
                <div className={`rounded-xl border p-3 ${revealedStyle}`}>
                  <p className={`flex items-start gap-2 font-medium ${body}`}>
                    {claim.isTrap
                      ? <TriangleAlert aria-hidden className={`mt-1 shrink-0 ${isDarkMode ? 'text-amber-400' : 'text-amber-600'}`} size={16} />
                      : <Check aria-hidden className={`mt-1 shrink-0 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-600'}`} size={16} />}
                    <span>{claim.text}</span>
                  </p>
                  <p className={`mt-1 pl-6 text-sm ${muted}`}>
                    <strong>{claim.isTrap ? 'Trap' : 'True'}{picked === i ? ' (your pick)' : ''}:</strong> {claim.why}
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setPicked(i)}
                  className={`w-full min-h-touch text-left rounded-xl border p-3 transition-colors ${body} ${
                    isDarkMode
                      ? 'border-neutral-600 hover:border-amber-400 hover:bg-neutral-700'
                      : 'border-neutral-300 hover:border-amber-500 hover:bg-amber-50'
                  }`}
                >
                  {claim.text}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <div aria-live="polite">
        {isRevealed && (
          <div className="mt-4">
            <p className={`font-bold ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>{verdict}</p>
            <dl className="mt-2 space-y-3">
              {explanation.map(({ label, text }) => (
                <div key={label}>
                  <dt className={`text-sm font-semibold ${muted}`}>{label}</dt>
                  <dd className={`leading-relaxed ${body}`}>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>

      {!isRevealed && (
        <button
          type="button"
          onClick={() => setIsSkipped(true)}
          className={`mt-2 min-h-touch px-1 text-sm underline underline-offset-2 ${muted}`}
        >
          Just show me
        </button>
      )}
    </section>
  );
};
