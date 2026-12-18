import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { keepEscapeInOpenSelect } from './escape-close';
import { PanelApp } from './PanelApp';
import './panel.css';

const container = document.getElementById('root');
if (!container) throw new Error('#root 요소가 없습니다.');

// 화면의 Esc 처리기들보다 먼저 걸려야 한다.
keepEscapeInOpenSelect();

createRoot(container).render(
  <StrictMode>
    <PanelApp />
  </StrictMode>,
);
