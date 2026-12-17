import { createElement as h, useEffect, useState } from 'react';
import { Box, Text } from 'ink';
import { states, views } from './model.mjs';
import { displayStatus, plain } from './format.mjs';

export function condition(row) {
  if (row.stale) return ['?', 'Offline', 'muted'];
  if (row.archived || row.stopped || row.completed) return ['▪', states[displayStatus(row)][0], 'muted'];
  if (row.status === 'needs-you') return ['!', 'Help', 'pink'];
  if (!row.worktree && !row.unread) return ['·', 'No tree', 'muted'];
  if (row.working && row.worktree) return ['▶', 'Running', 'green'];
  if (row.unread) return ['◆', 'Inbox', 'yellow'];
  return ['▪', states[row.status][0], row.status === 'done' ? 'green' : 'violet'];
}

const number = i => String(i).padStart(2, '0');
const line = (props, ...items) => h(Box, {height:1, overflow:'hidden', flexShrink:0, ...props}, ...items);
const fill = (...items) => h(Box, {flexBasis:0, flexGrow:1, overflow:'hidden'}, ...items);

// Coordinates mark the left edge of a four-cell car. One row is about
// two columns tall, so take two horizontal cells per tick on the straights.
export function circuit(width, height) {
  const end = 2 * Math.floor((width - 7) / 2);
  const path = [];
  for (let x = 4; x < end; x += 2) path.push([x,1,'▶']);
  for (let y = 2; y < height - 2; y++) path.push([end,y,'▼']);
  for (let x = end - 2; x >= 4; x -= 2) path.push([x,height-2,'◀']);
  for (let y = height - 3; y >= 2; y--) path.push([2,y,'▲']);
  return path;
}

function Track({width, height, cars, style, paused, slots}) {
  const {c} = style;
  const running = cars.filter(car => car.moving);
  const pits = cars.filter(car => !car.moving);
  const [tick, setTick] = useState(0);
  const focus = cars.find(car => car.selected);
  const broken = focus?.kind[0] === '!';
  const active = !paused && running.length > 0;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick(n => n + 1), 165);
    return () => clearInterval(id);
  }, [active]);
  const path = circuit(width, height);
  // Group adjacent cells into a single Ink span. Only this component ticks.
  const grid = Array.from({length:height}, () => Array(width).fill([' ',c.page,c.rail]));
  function put(x, y, text, fg, bg = c.rail) {
    for (const ch of text) grid[y][x++] = [ch,fg,bg];
  }
  for (const y of [0,height-1]) {
    const top = y === 0;
    put(1,y,(top ? '╭' : '╰') + '─'.repeat(width-4) + (top ? '╮' : '╯'),c.blue);
    for (let x = 5; x < width-6; x += 6) put(x,y,'━━',c.coral);
  }
  for (let y = 1; y < height-1; y++) {
    for (const x of [0,width-1]) put(x,y,'│',c.blue);
  }
  for (const [x,y,dir] of path) put(x+1,y,dir === '▶' || dir === '◀' ? '╌' : '·',c.border);
  put(Math.floor(width/2)-1,1,'░▓░',c.muted);
  for (let y = 3; y < height-3; y++) put(7,y,' '.repeat(width-14),c.ink,c.page);
  const pitRows = Math.ceil(pits.length / slots);
  const roomy = height >= pitRows + 12 && width >= 40;
  const first = Math.floor((height - pitRows - 1) / 2);
  if (roomy) {
    const x = Math.floor((width-23)/2);
    put(x,first-2,'▶ '+number(running.length)+' ON TRACK',c.green,c.page);
    put(x+14,first-2,'! '+number(pits.filter(car => car.kind[0] === '!').length)+' HELP',c.pink,c.page);
    if (first > 5) put(7,3,'╭'+'─'.repeat(width-16)+'╮',c.border,c.page);
    if (height > pitRows + 15) put(7,height-4,'╰'+'─'.repeat(width-16)+'╯',c.border,c.page);
  }
  const title = pits.length ? 'PIT LANE' : 'PITS EMPTY';
  put(Math.floor((width-title.length)/2),first,title,c.muted,c.page);
  pits.forEach(({id,kind,selected},i) => {
    const across = Math.min(slots,pits.length - Math.floor(i/slots)*slots);
    const x = Math.floor((width - across * 6 + 2) / 2) + (i % slots) * 6;
    const color = c[kind[2]];
    put(x,first+1+Math.floor(i/slots),kind[0]+id+' ',selected ? c.page : color,selected ? color : c.band);
  });
  // A larger side profile makes the selected car readable from across the pane.
  if (focus && roomy) {
    const x = Math.floor(width / 2) - 7;
    const y = Math.min(height - 6,first + pitRows + 3);
    const paint = broken ? c.pink : focus.color;
    if (broken) put(x+14,y,'░▒',c.muted,c.page);
    put(x,y,'▄    ▄██▄'+(broken ? '  ╱ !' : '    ▄'),paint,c.page);
    put(x,y+1,'▀███▌'+focus.id+'▐█████▀',paint,c.page);
    put(x,y+2,broken ? '  ◉       ▬' : '  ◉       ◉',c.muted,c.page);
  }
  running.forEach(({id,color,selected},i) => {
    const [x,y,dir] = path[(tick + Math.floor(i * path.length / running.length)) % path.length];
    const car = dir === '◀' ? dir+id+'╸' : '╺'+id+dir;
    put(x,y,car,selected ? c.page : color,selected ? color : c.band);
  });
  return h(Box,{width,height,flexDirection:'column'}, grid.map((cells,y) => {
    const spans = [];
    for (const [ch,fg,bg] of cells) {
      const prev = spans.at(-1);
      if (prev && prev.fg === fg && prev.bg === bg) prev.text += ch;
      else spans.push({text:ch,fg,bg});
    }
    return h(Text,{key:y,wrap:'truncate'}, spans.map(({text,fg,bg},i) =>
      h(Text,{key:i,color:fg,backgroundColor:bg,bold:true},text)));
  }));
}

export function Race({data, width, height, style, rowTarget}) {
  const {entries, current, state} = data;
  const {c, label, muted} = style;
  const side = width >= 78;
  const tower = side ? Math.min(42,Math.floor(width*.39)) : width;
  const w = side ? width-tower-1 : width;
  const details = height >= 14 ? 3 : 1;
  const space = height - details - 1;
  const showTrack = space >= (side ? 9 : 11);
  const trackHeight = showTrack ? Math.min(27,side ? space : Math.max(9,Math.floor(space*.62))) : 0;
  const slots = Math.floor((w-14)/6);
  const towerHeight = side ? space : space-trackHeight;
  const size = Math.max(1,Math.min(30,towerHeight,showTrack ? slots*(trackHeight-7) : 30,
    showTrack ? Math.floor(circuit(w,trackHeight).length/3) : 30));
  const start = Math.max(0, Math.floor(state.index/size)*size);
  const colors = [c.aqua,c.yellow,c.violet,c.coral,c.green,c.blue,c.pink];
  const cars = entries.slice(start,start+size).map((row,i) => {
    const kind = condition(row);
    return {row, id:number(i+1), kind, selected:row === current, moving:kind[0] === '▶', color:colors[i%colors.length]};
  });
  const blocked = entries.filter(row => condition(row)[0] === '!').length;
  const focus = cars.find(car => car.selected);
  const reason = current?.status === 'needs-you' && current.notes.find(note => note.status === 'needs-you')?.reason;
  return h(Box,{width,height,flexDirection:'column'},
    line({paddingX:1}, fill(label(width < 42 ? 'RACE' : '▞▞ RACETRACK  ',c.accent,true),width >= 42 && muted(views[state.view])),
      state.paused && label('Ⅱ  ',c.yellow), label('! '+blocked+(width < 42 ? '  ' : ' help  '),c.pink,true),
      muted(entries.length ? (start+1)+'–'+(start+cars.length)+' / '+entries.length : '0')),
    !cars.length ? h(Box,{height:space,alignItems:'center',justifyContent:'center'}, muted('No sessions in this view')) :
    h(Box,{height:space,flexDirection:side ? 'row' : 'column',justifyContent:'space-between'},
      showTrack && h(Box,{width:w,height:side ? space : trackHeight,flexDirection:'column',justifyContent:'center'},
        h(Track,{width:w,height:trackHeight,cars,style,slots,paused:state.paused || state.themeIndex !== undefined})),
      h(Box,{width:tower,height:towerHeight,flexDirection:'column'},
        cars.map(({row,id,kind,selected,color}) =>
          line({key:row.id,ref:rowTarget?.(row.id),backgroundColor:selected ? c.selected : c.rail},
            label(selected ? '›' : ' ',c.white),label(id+' ',color,true),
            fill(label(row.worktree || row.slug,selected ? c.white : c.ink,selected)),
            row.unread && kind[0] !== '◆' ? label('◆',c.yellow) : null,
            label(' '+kind[0]+' '+kind[1].padEnd(8),c[kind[2]],true))))),
    focus && line({backgroundColor:c.band,paddingX:1},label('#'+focus.id+' ',focus.color,true),
      fill(label(current.project+' / '+current.slug,c.white,true)),label(' '+current.host,c.aqua)),
    focus && details > 1 && line({paddingX:1},label(current.worktree ? current.worktree : 'No recorded worktree',c.violet),
      muted('  ·  '+states[displayStatus(current)][0]+'  ·  '+current.progress+' shipped')),
    focus && details > 1 && line({paddingX:1},label(plain(reason || current.title),focus.kind[0] === '!' ? c.pink : c.ink)));
}
