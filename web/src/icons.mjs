// Hand-drawn, shared 24-unit construction grid.
const symbols={
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.2 9.2a2.8 2.8 0 1 1 4 2.5q-1.2.6-1.2 2.2M12 17h.01"/>',
  shield:'<path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Zm-4 9.7 2.6 2.7L16 9"/>',
  chevron:'<path d="m6 9 6 6 6-6"/>',
  next:'<path d="m9 6 6 6-6 6"/>',
  arrow:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
  ruler:'<path d="M3 15 15 3l6 6L9 21Zm4-4 2.5 2.5M10 8l2 2m1-5 2.5 2.5"/>',
  pencil:'<path d="m4 16 12-12q1.5-1.5 3 0l1 1q1.5 1.5 0 3L8 20l-5 1Zm10-10 4 4"/>',
  upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v4q0 2 2 2h12q2 0 2-2v-4"/>',
  download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v3q0 2 2 2h12q2 0 2-2v-3"/>',
  brush:'<path d="m4 15 11-12 6 6-12 11H7L3 16Zm5-5 6 6m-6 4h12"/>',
  expand:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  collapse:'<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>',
  table:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 10v10"/>',
  rotate:'<path d="M4 10a8.5 8.5 0 1 1 2 8M4 4v6h6"/>',
  flag:'<path d="M5 21V4q3-2 7 0t7 0v10q-3 2-7 0t-7 0"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  play:'<path d="M6 4.8q0-2 2-.8l12 7.2q1.4.8 0 1.6L8 20q-2 1.2-2-.8Z" fill="currentColor" stroke="none"/>',
  reset:'<path d="M3 5v6h6M3.3 11a8.7 8.7 0 1 1 2 7M12 7.5V12l3 2"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  check:'<path d="m4.5 12.5 5 5L20 6.5"/>',
  done:'<circle cx="12" cy="12" r="9"/><path d="m8 12 2.8 3L16 9"/>',
  alert:'<path d="M10.5 4q1.5-2.7 3 0L22 19q1 2-1.5 2h-17Q1 21 2 19ZM12 9v5m0 3h.01"/>',
  trace:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  scan:'<path d="M3 8V6q0-3 3-3h2m8 0h2q3 0 3 3v2M3 16v2q0 3 3 3h2m8 0h2q3 0 3-3v-2M2 12h20"/>',
  plan:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M10 3v18m0-8h11"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.6"/><path d="m4 18 5-5 3 3 5-6 4 5"/>',
  receipt:'<path d="M5 3h14v18l-4-2-3 2-3-2-4 2Zm4 5h6m-6 4h6"/>',
  print:'<path d="M6 8V3h12v5M6 17H3V9h18v8h-3m-12-3h12v7H6Zm11-2h.5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 3"/>'
};
export function icon(name) {
  return `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${symbols[name]||''}</svg>`;
}
export function hydrate(root=document) {
  for (const host of root.querySelectorAll('[data-icon]')) host.outerHTML=icon(host.dataset.icon);
}
