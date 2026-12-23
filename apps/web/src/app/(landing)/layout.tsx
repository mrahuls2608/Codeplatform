import '@fontsource/space-grotesk/latin-400.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-600.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import '@fontsource/jetbrains-mono/latin-800.css';

import type { ReactNode } from 'react';

/** Landing style: the scroll-animated home page, with its own display fonts. */
export default function LandingLayout({ children }: { children: ReactNode }) {
  return children;
}
