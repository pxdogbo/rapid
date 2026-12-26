// A Codex server can drop REX_BLOCK between the chat and its shell. Resolve
// the chat's own pane before considering any window outside Rex. Never pick
// the globally focused pane or send keystrokes to an existing terminal.
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { backgroundChat, isRexPane, myPane, rex, rexBin, rexJson } from '../collab-live/mux.mjs';

import { launchArgs, switchScope } from './scope.mjs';

const call = (id, method) => JSON.parse(rex(['block', 'call', '-s', id, '-b', id, method]));
const inspect = id => rexJson(['block', 'inspect', '-s', id, id]).block;
const pathOf = path => { try { return realpathSync(path); } catch { return path; } };

export function matchChat(panes, cwd, clients) {
  // A tmux client inside Rex is the anchor for the entire inner session.
  const matches = panes.filter(({ foreground: fg }) => {
    if (!fg) return false;
    if (clients.length) return clients.includes(fg.pid);
    return /^(codex|claude|opencode|\d+\.\d+\.\d+)$/.test(fg.name) && pathOf(fg.cwd) === pathOf(cwd);
  });
  if (matches.length > 1) throw new Error('More than one Rex pane matches this chat.');
  return matches[0]?.block;
}

export function rexAnchor(clients, required) {
  // A background Claude chat inherits another chat's REX_BLOCK (see mux.mjs).
  const own = backgroundChat() ? myPane() : process.env.REX_BLOCK;
  if (own) {
    if (!isRexPane(own)) throw new Error('Invalid Rex pane.');
    return inspect(own);
  }
  let sessions = [];
  if (rexBin()) {
    try { sessions = rexJson(['ls']).sessions; }
    catch (error) { if (required) throw error; }
  }
  const panes = [];
  for (const { session_id } of sessions) {
    const { blocks } = rexJson(['block', 'ls', '-s', session_id]);
    for (const block of blocks) {
      if (block.creator_name !== 'com.superlogical.terminal' || block.label === 'Rapid Dash') continue;
      const { foreground } = call(block.block_id, 'process');
      panes.push({ block, foreground });
    }
  }
  const anchor = matchChat(panes, process.cwd(), clients);
  if (!anchor && required) throw new Error('No matching Rex chat pane.');
  return anchor;
}

function sibling(anchor) {
  const { blocks } = rexJson(['block', 'ls', '-s', anchor.block_id]);
  return blocks.find(b => b.window_id === anchor.window_id && b.label === 'Rapid Dash')?.block_id;
}

export async function openInRex(anchor, board, scope) {
  const id = anchor.block_id;
  let pane = sibling(anchor);
  if (pane) {
    const { child, foreground } = call(pane, 'process');
    if (!child?.script || pathOf(child.script) !== pathOf(board) || foreground?.pid !== child.pid ||
        await switchScope(child.pid, scope) !== 'ok') throw new Error('Finish the open action or restart Rapid Dash.');
  } else {
    try {
      const result = JSON.parse(rex(['split', '-s', id, '-b', id, '--split=right', '--ratio', '48',
        '--label', 'Rapid Dash', '--focus=false', '--shell=none', '-c', homedir(),
        '--json', '--', process.execPath, board, ...launchArgs(scope)]));
      pane = result.block_ids[0];
    } catch (error) {
      // A timeout may happen after a successful split. Never repeat the split.
      pane = sibling(anchor);
      if (!pane) throw error;
    }
  }
  if (!isRexPane(pane) || inspect(pane).window_id !== anchor.window_id) return null;
  for (let attempt = 0; attempt < 12; attempt++) {
    if (call(pane, 'modes').screen === 'alternate') {
      const screen = rex(['capture', '-s', pane, '-b', pane, '--trim']);
      if (screen.split('\n').slice(0, 3).some(line => /\brapid dash\b/i.test(line))) return 'Rex beside this chat';
    }
    await delay(250);
  }
  return null;
}
