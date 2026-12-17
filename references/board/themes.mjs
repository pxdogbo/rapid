// Accent drives navigation. Success, warning, work and attention have
// separate roles so a pink or yellow accent never redefines a status.
const dark = {
  green:'#68e6a1', yellow:'#f9d879', blue:'#91c4ff', pink:'#ff99bb',
  muted:'#bcc2cf', ink:'#e5e6e9', white:'#ffffff',
};

function palette(id, name, page, rail, band, selected, border, accent, overrides = {}) {
  const c = { ...dark, page, rail, band, selected, border, accent, ...overrides };
  return { id, name, colors:c };
}

export const themes = [
  palette('rapid', 'Rapid', '#202124', '#26272b', '#303136', '#254237', '#47494f', '#68e6a1',
    { yellow:'#e2f96b', blue:'#82b9ff', pink:'#ff85b3', muted:'#b0b3bb' }),
  palette('midnight', 'Midnight', '#101829', '#151f34', '#1d2b45', '#213959', '#405474', '#80baff',
    { ink:'#dceaff', blue:'#83d9ff', muted:'#a7bbda' }),
  palette('lavender', 'Lavender', '#211c2c', '#292338', '#352d46', '#423459', '#66547c', '#d2adff',
    { ink:'#efe7ff', muted:'#c9badd', pink:'#ffa6cc' }),
  palette('ember', 'Ember', '#231e1c', '#2d2521', '#382e28', '#50301e', '#735444', '#ffad70',
    { ink:'#f7e9dc', muted:'#d4bdad', yellow:'#ffdf77' }),
  palette('matcha', 'Matcha', '#1c231c', '#242d24', '#313a2d', '#34452f', '#58694f', '#b9df92',
    { ink:'#e8f0da', muted:'#bdcdaa', green:'#7ce8af', pink:'#ffa7b5' }),
  palette('tokyo-night', 'Tokyo Night', '#1a1b26', '#202233', '#282c42', '#373458', '#50577a', '#bb9af7',
    { ink:'#c0caf5', muted:'#a9b5df', blue:'#89c3ff', green:'#9ece6a', pink:'#ff91b4', yellow:'#ffc47b' }),
  palette('monochrome', 'Monochrome', '#1b1b1d', '#242426', '#303032', '#414143', '#606064', '#f1f1f2',
    { ink:'#dedee0', muted:'#bdbdbf', blue:'#d1d1d4', green:'#a6e3bc', yellow:'#f4da91', pink:'#ffadba' }),
  palette('paper', 'Paper', '#f8f6f0', '#efede6', '#e4e1d8', '#d4dfdc', '#9c9b94', '#263a42',
    { ink:'#2e353a', white:'#151d21', muted:'#505a60', green:'#11633d', yellow:'#774e00', blue:'#184e88', pink:'#94264b' }),
  palette('bubblegum', 'Bubblegum', '#291e29', '#332437', '#402c40', '#502e49', '#784760', '#ff9acf',
    { ink:'#ffe4f2', muted:'#dbb9d1', pink:'#ffaf9e', blue:'#95d8ff' }),
  palette('ocean', 'Ocean', '#102329', '#142e36', '#1c3942', '#1e424c', '#396672', '#64e3ed',
    { ink:'#d8f6f8', muted:'#a4cdd2', green:'#82ebb9', blue:'#95c5ff' }),
];

function tint(base, color) {
  const rgb = hex => hex.slice(1).match(/../g).map(channel => parseInt(channel,16));
  const fg = rgb(color);
  return '#' + rgb(base).map((v,i) => Math.round(v * .88 + fg[i] * .12).toString(16).padStart(2,'0')).join('');
}

export function themeTokens(theme) {
  const c = theme.colors;
  const statusColors = {
    'needs-you': c.pink, inbox: c.pink, handoff: c.blue, working: c.blue, queued: c.muted,
    done: c.green, parked: c.yellow, shipped: c.green, dropped: c.muted, empty: c.muted,
    stopped: c.yellow, archived: c.muted,
  };
  const badgeColors = Object.fromEntries(Object.entries(statusColors).map(([k,v]) => [k,tint(c.page,v)]));
  if (theme.id === 'rapid') Object.assign(badgeColors, {
    working:'#25374d', queued:'#33353b', 'needs-you':'#4a2b3a', inbox:'#4a2b3a',
    done:'#203f31', shipped:'#203f31', stopped:'#443728', parked:'#443728',
    handoff:c.band, dropped:c.band, empty:c.band, archived:c.band,
  });
  const projects = theme.id === 'rapid' ? [c.green,'#2b82f6','#ff4281',c.blue,c.pink] :
    theme.id === 'monochrome' ? [c.white,c.muted,c.ink] : [c.accent,c.blue,c.pink,c.green,c.yellow];
  function projectColor(project) {
    let hash = 0;
    for (const ch of project) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return projects[hash % projects.length];
  }
  return { c, statusColors, badgeColors, priorityColors:[c.muted,c.pink,c.yellow,c.blue], projectColor };
}

export function activeTheme(state) {
  return themes[state.themeIndex] ?? themes.find(item => item.id === state.theme) ?? themes[0];
}
