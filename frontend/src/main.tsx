import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { applyReduceMotionToDocument, applyThemeToDocument, loadReduceMotion, loadStoredPalette } from './theme/palettes';

// Apply saved theme before first paint
applyThemeToDocument(loadStoredPalette());
applyReduceMotionToDocument(loadReduceMotion());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
