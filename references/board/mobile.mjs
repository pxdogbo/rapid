// Alternate-screen coordinates are one-based in SGR mouse reports.
// Only act on a primary press or wheel event. Ink handles keyboard input.
export function pointerReader(onPress) {
  let tail = '', paste = false;
  return chunk => {
    const source = tail + chunk.toString();
    tail = '';
    for (const match of source.matchAll(/\x1b\[(200~|201~|<(0|64|65);(\d{1,5});(\d{1,5})M)/g)) {
      if (match[1] === '200~') paste = true;
      else if (match[1] === '201~') paste = false;
      else if (!paste) onPress(Number(match[2]),Number(match[3])-1,Number(match[4])-1);
    }
    const last = source.lastIndexOf('\x1b');
    if (last >= 0 && source.length - last <= 24 && /^\x1b(?:\[(?:[\d;<]*))?$/.test(source.slice(last))) {
      tail = source.slice(last);
    }
  };
}

export function mobileTabs(state, view, width) {
  if (state.move || state.themeIndex !== undefined || state.palette || state.searching ||
      state.disk?.confirm || state.disk?.pending || state.collab?.busy || state.collab?.confirm) return [];
  const up = ['upArrow','↑','Up','blue'];
  const down = ['downArrow','↓','Down','blue'];
  const back = ['escape','Esc','Back','accent'];
  if (state.help || state.collab || state.disk?.result) return [back,up,down];
  if (state.disk) return [back,up,down,['tab','Tab','Mac','aqua']];
  if (state.expanded) return [back,up,down,['i','i','Inbox','pink'],['tab','Tab','Next','aqua']];
  if (state.sidebar) return [back,up,down,['return','↵','Choose','green']];
  if (state.kanban) return [ ['b','b','List','accent'],['leftArrow','←','Prev','violet'],
    ['rightArrow','→','Next','blue'],['v','v','Race','yellow'],['0','0','Menu','aqua'] ];
  return [
    ['1','1','Open','green',0],
    ['2','2',width < 40 ? 'Me' : 'For me','pink',1],
    ['5','5',width < 40 ? 'Work' : 'Active','blue',4],
    ['v','v',state.race ? 'List' : 'Race','yellow'],
    ['leftArrow','←','Menu','violet'],
  ].map(([key,hint,title,color,index]) => {
    const selected = state.race ? key === 'v' :
      index === state.view || (key === 'leftArrow' && ![0,1,4].includes(state.view));
    const n = index === undefined ? undefined : view.counts[index];
    return [key,n === undefined ? hint : hint+'·'+(n > 99 ? '99+' : n),title,color,selected];
  });
}
