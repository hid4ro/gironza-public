import { useState, type ReactNode } from 'react';

export function ParticipantAvatar({ url, name, children }: { url?: string; name: string; children: ReactNode }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  // Uploaded, generated and downloaded portraits are stored locally as data URLs.
  if (!url?.startsWith('data:image/') || url === failedUrl) return children;
  return <img src={url} alt={name} className="w-full h-full object-cover" onError={() => setFailedUrl(url)} />;
}
