import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LandingPage } from './app/landing-page';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

createRoot(root).render(
  <StrictMode>
    <LandingPage />
  </StrictMode>,
);
