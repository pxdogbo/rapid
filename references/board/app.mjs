import { createElement, useSyncExternalStore } from 'react';
import { render, useApp, useInput, usePaste, useWindowSize } from 'ink';
import { Dashboard, layout } from './view.mjs';

const specialKeys = ['upArrow', 'downArrow', 'leftArrow', 'rightArrow', 'return', 'escape',
  'tab', 'backspace', 'delete', 'pageUp', 'pageDown', 'home', 'end'];

function App({ workspace }) {
  const { exit } = useApp();
  const data = useSyncExternalStore(workspace.subscribe, workspace.snapshot);
  const { columns, rows } = useWindowSize();
  const sizes = layout(data, columns, rows);
  useInput((text, key) => {
    if (key.eventType === 'release') return;
    if (key.ctrl && text === 'd') return exit();
    const special = specialKeys.find(name => key[name]);
    const input = special || (key.ctrl ? 'ctrl+' + text : text);
    if (!special && (key.meta || key.super)) return;
    if (workspace.press(input, special || key.ctrl ? '' : text, sizes.maxScroll) === 'quit') exit();
  });
  // A pasted command must never trigger pin, priority, stop or quit.
  usePaste(text => {
    if (data.state.searching || data.state.palette) workspace.press('paste', text);
  });
  return createElement(Dashboard, { data, columns, rows, sizes });
}

export async function run(workspace) {
  workspace.start();
  try {
    // Let a small local scan settle before the first paint. Never wait for SSH.
    await new Promise(resolve => setImmediate(resolve));
    const app = render(createElement(App, { workspace }), {
      alternateScreen: true, interactive: true, incrementalRendering: true, maxFps: 60,
    });
    const close = () => app.unmount();
    process.stdin.once('end', close);
    process.once('SIGHUP', close);
    process.once('SIGTERM', close);
    try { await app.waitUntilExit(); }
    finally {
      process.stdin.off('end', close);
      process.off('SIGHUP', close);
      process.off('SIGTERM', close);
    }
  } finally { workspace.stop(); }
}
