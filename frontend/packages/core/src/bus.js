// Navigation contract between micro-frontends: an MFE asks the SHELL to open another MFE by name.
// No MFE imports another MFE; they only share this tiny event bus.
const listeners = new Set();
export function navigate(to, params) { listeners.forEach((l) => l(to, params)); }
export function onNavigate(fn) { listeners.add(fn); return () => listeners.delete(fn); }
