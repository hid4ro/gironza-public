import { ExternalLink } from 'lucide-react';
import { appUrl } from '../mode';

/** Shown where the demo keeps a control visible but does not run it. */
export function DemoNotice({ className = '' }: { className?: string }) {
  return (
    <p role="status" className={`demo-notice text-sm text-ink-2 bg-paper-3 border border-rule rounded-[10px] p-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      <span>アプリを開くと使えます</span>
      <a href={appUrl()} target="_blank" rel="noopener" className="underline font-bold inline-flex items-center gap-0.5">
        アプリを開く <ExternalLink size={11} />
      </a>
    </p>
  );
}
