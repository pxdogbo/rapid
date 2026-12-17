// A small, independent terminal below the owning chat. Only the local
// eight-character room ID crosses the launcher boundary.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rapidHome } from '../sessions.mjs';
import { isRexPane, rex } from './mux.mjs';
import { nextStep } from './invite-pane.mjs';

export function showBar(pane,key) {
  const cmd = [process.execPath,fileURLToPath(new URL('./invite.mjs',import.meta.url)),'bar',key];
  const home = 'RAPID_HOME=' + rapidHome();
  if (isRexPane(pane)) {
    rex(['split','-s',pane,'-b',pane,'--split=below','--ratio','10','--focus=false',
      '--shell=none','--label','Rapid · External agent','--env',home,'--',...cmd]);
  } else {
    execFileSync('tmux',['split-window','-v','-d','-l','2','-t',pane,'-e',home,...cmd],
      { stdio:'ignore',timeout:5000 });
  }
}

export function barLayout(row, width, confirm = false) {
  const { role, state, stale, expires, key, leaving } = row;
  const host = role === 'host';
  const live = state === 'connected';
  const peer = host ? 'guest' : 'host';
  const status = leaving ? 'Ending…' : stale ? 'Reconnecting' : live ? 'Connected' :
    state === 'waiting' ? 'Waiting' : 'Pending';
  const action = leaving ? 'Ending…' : confirm ? 'Y End · N Back' :
    !live ? 'X Cancel' : host ? 'X Disconnect' : 'X Leave';
  const button = ' ' + action + ' ';
  const space = Math.max(0,width-button.length);
  const title = [' ● External ' + peer + '  ·  ' + status,' ● External ' + peer,' External',' EXT'].find(s => s.length <= space) || '';
  const time = Math.max(0, Math.ceil(expires - Date.now()/1000));
  const timer = Math.floor(time/60) + ':' + String(time%60).padStart(2,'0');
  // The next step comes first, so a narrow strip only ever drops the details.
  const step = nextStep(row);
  let subtitle = ' ' + (confirm ? 'End call for both agents?' : step);
  for (const part of confirm ? [] : [timer + ' left', key, 'Rapid disconnect ends it']) {
    if (subtitle.length + part.length + 5 > width) break;
    subtitle += '  ·  ' + part;
  }
  const bg = '\x1b[48;2;36;41;49m';
  const color = live && !stale && !leaving ? '112;227;165' : '252;206;101';
  const first = bg + '\x1b[1;38;2;' + color + 'm' + title.padEnd(space) +
    '\x1b[48;2;91;45;56m\x1b[38;2;255;204;208m' + button.slice(0,width);
  return { first, second:bg + '\x1b[0;38;2;187;199;211m' + bg + subtitle.slice(0,width).padEnd(width),
    start:space + 1 };
}

export function runBar(key, summary, leave) {
  const dir = join(rapidHome(),'invites',key);
  const out = process.stdout, input = process.stdin;
  if (!input.isTTY || !out.isTTY || !existsSync(join(dir,'key'))) throw new Error('No active terminal call.');
  let confirm = false, start, ending = false, last = '';
  function draw() {
    if (!existsSync(join(dir,'key'))) process.exit(0);
    const row = summary(key);
    if (row.expires * 1000 <= Date.now()) process.exit(0);
    const layout = barLayout(row,Math.max(1,out.columns-1),confirm);
    start = layout.start;
    const frame = '\x1b[H\x1b[2J' + layout.first + '\x1b[0m' +
      (out.rows > 1 ? '\x1b[2;1H' + layout.second + '\x1b[0m' : '');
    if (frame !== last) out.write(frame);
    last = frame;
    writeFileSync(join(dir,'bar'),String(Date.now()),{mode:0o600});
  }
  input.setRawMode(true);
  out.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h');
  process.once('exit',()=>out.write('\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l'));
  input.on('data',data=>{
    if (ending) return;
    const keypress = data.toString();
    const click = /^\x1b\[<0;(\d+);1M$/.exec(keypress);
    const x = Number(click?.[1]);
    if (confirm && (/^[yY]$/.test(keypress) || (x >= start && x < start+7))) {
      ending = true;
      leave().catch(()=>{ ending = false; });
    } else if (keypress === '\x1b' || /^[nN]$/.test(keypress) || (confirm && x >= start+7)) confirm = false;
    else if (/^[xX]$/.test(keypress) || x >= start) confirm = true;
    draw();
  });
  out.on('resize',()=>{last = '';draw();});
  draw();
  setInterval(draw,1000);
  // A closed control pane stops local delivery immediately. The watcher
  // retries relay cleanup if the network is down.
  process.once('SIGHUP',()=>{
    if (existsSync(join(dir,'key'))) writeFileSync(join(dir,'leaving'),'true',{mode:0o600});
    process.exit(0);
  });
}
