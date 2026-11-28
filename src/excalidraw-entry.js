// Ponto de entrada do pacote da Lousa (Excalidraw + React), gerado em public/vendor/excalidraw/ por `npm run build`.
// A interface é JavaScript puro; este módulo só é baixado quando a Lousa é aberta.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Excalidraw, serializeAsJSON, restoreElements, CaptureUpdateAction } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';

export { serializeAsJSON, restoreElements, CaptureUpdateAction };

// Monta o editor em `el`; devolve a função que desmonta. onApi recebe a API imperativa do Excalidraw.
export function mountExcalidraw(el, { initialData, onChange, onApi, langCode = 'pt-BR' }) {
  const root = createRoot(el);
  root.render(createElement(Excalidraw, {
    initialData,
    onChange,
    excalidrawAPI: onApi,
    langCode,
    UIOptions: { canvasActions: { loadScene: true, export: { saveFileToDisk: true }, saveToActiveFile: false } },
  }));
  return () => root.unmount();
}
