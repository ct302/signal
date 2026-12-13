import React from 'react';
import { Loader2 } from 'lucide-react';

interface StreamingPreviewProps {
  technical: string;
  analogy: string;
  domain: string;
  domainEmoji: string;
  isDarkMode: boolean;
  renderRichText: (text: string) => React.ReactNode;
}

/** The lesson as it's being written, shown until the full interactive view is ready. */
export const StreamingPreview: React.FC<StreamingPreviewProps> = ({
  technical,
  analogy,
  domain,
  domainEmoji,
  isDarkMode,
  renderRichText
}) => {
  const section = (label: string, text: string) => text && (
    <section>
      <h3 className={`text-xs font-bold uppercase tracking-wider mb-2 ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
        {label}
      </h3>
      <p className={`text-lg leading-relaxed whitespace-pre-line ${isDarkMode ? 'text-neutral-200' : 'text-neutral-700'}`}>
        {renderRichText(text)}
      </p>
    </section>
  );

  return (
    <div
      aria-busy="true"
      className={`rounded-2xl shadow-lg border p-5 md:p-8 space-y-6 ${
        isDarkMode ? 'bg-neutral-800 border-neutral-700' : 'bg-white border-neutral-200'
      }`}
    >
      {section('Technical', technical)}
      {section(`${domainEmoji} ${domain}`, analogy)}
      <div className={`flex items-center gap-2 text-sm ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
        <Loader2 className="animate-spin" size={14} />
        <span>{analogy ? 'Connecting the two...' : 'Writing your explanation...'}</span>
      </div>
    </div>
  );
};
