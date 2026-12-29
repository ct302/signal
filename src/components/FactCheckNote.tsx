import React from 'react';
import { CircleAlert, Loader2, ShieldCheck } from 'lucide-react';
import { FactCheck } from '../types';

interface FactCheckNoteProps {
  factCheck: FactCheck | null; // null while the check is still running
  isDarkMode: boolean;
  renderRichText: (text: string) => React.ReactNode;
}

/** Tells the learner whether the explanation has been checked, and exactly what was changed. */
export const FactCheckNote: React.FC<FactCheckNoteProps> = ({ factCheck, isDarkMode, renderRichText }) => {
  const muted = isDarkMode ? 'text-neutral-400' : 'text-neutral-600';
  const line = `flex items-center gap-2 text-sm ${muted}`;

  if (!factCheck) {
    return (
      <div className={`${line} px-1`} role="status">
        <Loader2 className="animate-spin shrink-0" size={14} />
        <span>Checking the facts in this explanation...</span>
      </div>
    );
  }

  if (factCheck.status === 'unavailable') {
    return (
      <div className={`${line} px-1`} role="status">
        <CircleAlert className={`shrink-0 ${isDarkMode ? 'text-amber-400' : 'text-amber-600'}`} size={14} />
        <span>This couldn't be fact-checked, so double-check anything important.</span>
      </div>
    );
  }

  const icon = <ShieldCheck className={`shrink-0 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-600'}`} size={14} />;
  const { corrections } = factCheck;
  if (corrections.length === 0) {
    return (
      <div className={`${line} px-1`} role="status">
        {icon}
        <span>A second AI check found nothing to correct.</span>
      </div>
    );
  }

  return (
    <details className="px-1">
      <summary className={`${line} cursor-pointer`}>
        {icon}
        <span className="underline underline-offset-2">
          A second AI check flagged {corrections.length} {corrections.length === 1 ? 'statement' : 'statements'}. See what changed
        </span>
      </summary>
      <ul className="mt-3 space-y-3">
        {corrections.map(({ before, after, why }) => (
          <li key={before} className={`text-sm border-l-2 pl-3 ${isDarkMode ? 'border-neutral-600 text-neutral-200' : 'border-neutral-300 text-neutral-800'}`}>
            <p className={muted}><strong>Was:</strong> {renderRichText(before)}</p>
            <p><strong>Now:</strong> {after ? renderRichText(after) : 'Left as it was, but treat it with doubt.'}</p>
            {why && <p className={muted}><strong>Why:</strong> {renderRichText(why)}</p>}
          </li>
        ))}
      </ul>
    </details>
  );
};
