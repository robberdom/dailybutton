import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

export const Splash = () => {
  return (
    <div className="app" data-phase="idle" style={{ minHeight: '100%' }}>
      <div className="field" style={{ minHeight: '100svh', borderRadius: 0 }}>
        <header className="top">
          <span className="mark">Daily Button</span>
        </header>
        <main className="stage" style={{ justifyContent: 'center', paddingBottom: '1.5rem' }}>
          <h1 className="mood" style={{ fontSize: 'clamp(2.5rem, 14vw, 4.5rem)' }}>
            One try
            <br />a day.
          </h1>
          <div className="dial" style={{ width: 'min(13rem, 60vw)' }}>
            <button
              className="arm"
              style={{ fontSize: '1.75rem' }}
              onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
            >
              Play
            </button>
          </div>
          <p className="rule">Cash out before it blows.</p>
        </main>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
