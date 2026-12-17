import { createElement, useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react';
import { render, useApp, useInput, usePaste, useWindowSize, measureElement } from 'ink';
import { pointerReader } from './mobile.mjs';
import { Dashboard, layout } from './view.mjs';

const specialKeys = ['upArrow', 'downArrow', 'leftArrow', 'rightArrow', 'return', 'escape',
  'tab', 'backspace', 'delete', 'pageUp', 'pageDown', 'home', 'end'];

function App({ workspace }) {
  const { exit } = useApp();
  const data = useSyncExternalStore(workspace.subscribe, workspace.snapshot);
  const { columns, rows } = useWindowSize();
  const sizes = layout(data, columns, rows);
  const targets = useRef(new Map());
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
  const touch = sizes.tabs.length > 0 && process.env.RAPID_NO_MOUSE !== '1';
  const handlePointer = useEffectEvent((button,x,y) => {
    if (data !== workspace.snapshot()) return;
    if (button === 64 || button === 65) {
      workspace.press(button === 64 ? 'upArrow' : 'downArrow','',sizes.maxScroll);
      return;
    }
    for (const [action,node] of targets.current) {
      const rect = measureElement(node);
      if (x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) {
        workspace.tap(action,sizes.maxScroll);
        return;
      }
    }
  });
  // Ink's readable listener owns stdin. Observe the chunks it reads without
  // consuming them, and preserve partial reports across background refreshes.
  useEffect(() => {
    if (!touch) return;
    const input = pointerReader(handlePointer);
    const reset = () => process.stdout.write('\x1b[?1006l\x1b[?1000l');
    process.stdin.on('data',input);
    process.once('exit',reset);
    process.stdout.write('\x1b[?1000h\x1b[?1006h');
    return () => {
      process.stdin.off('data',input);
      process.off('exit',reset);
      reset();
    };
  },[touch]);
  return createElement(Dashboard, { data, columns, rows, sizes, targets });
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
