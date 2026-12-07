import React from 'react';

export function PanelActionIcon({action}: {action: 'close' | 'collapse' | 'expand' | 'switch' | 'ask' | 'import' | 'selectAll' | 'clear' | 'reply' | 'resolve' | 'retry' | 'edit' | 'delete' | 'prompt' | 'openReading' | 'markQuestion' | 'markAttention' | 'markCross'}) {
  const paths = {
    close: 'M4 4l8 8m0-8-8 8',
    collapse: 'M10 3L5 8l5 5',
    expand: 'M6 3l5 5-5 5',
    switch: 'M2 5h11l-2-2m3 8H3l2 2',
    ask: 'M13 10H7l-4 3V3h10v7ZM6 6.5h4M8 4.5v4',
    import: 'M8 2v8m-3-3 3 3 3-3M3 10v4h10v-4',
    selectAll: 'M6 2h8v8m-4-6H2v10h10v-4M4 9l2 2 4-4',
    clear: 'M2 2h12v12H2zM5 5l6 6m0-6-6 6',
    reply: 'M1.5 8s2.35-4.5 6.5-4.5S14.5 8 14.5 8 12.15 12.5 8 12.5 1.5 8 1.5 8Zm8.25 0a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Z',
    resolve: 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM5 8l2 2 4-4',
    retry: 'M2 7a6 6 0 1 1 1 5M2 3v4h4',
    edit: 'm3 10 7.5-7.5 3 3L6 13H3zM9 4l3 3',
    delete: 'M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 7v4m2-4v4',
    prompt: 'M11 3H4v11h9V5l-2-2ZM2 11V1h7M6 7l2 1.5L6 10m3.5 0H11',
    markQuestion: 'M6 5a2 2 0 1 1 3 1.75C8 7.4 8 8 8 9m0 3h.01',
    markAttention: 'M8 3v6m0 3h.01',
    markCross: 'm4.5 4.5 7 7m0-7-7 7',
    openReading: 'M13.5 8h-11m4.5-4.5L2.5 8 7 12.5',

  };
  return <svg className={action === 'collapse' || action === 'expand' ? 'outline-direction-icon' : undefined}
    aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[action]}/></svg>;
}
