// Accent drives navigation. Success, warning, work and attention have
// separate roles so a pink or yellow accent never redefines a status.
// Each family has its own secondary hues, including the project labels,
// navigation keys, badges, callouts and document headings.
function palette(id, name, surfaces, text, highlights) {
  const [page,rail,band,selected,border] = surfaces;
  const [white,ink,muted] = text;
  const [accent,blue,violet,pink,coral,yellow,green,aqua] = highlights;
  return { id, name, colors:{page,rail,band,selected,border,white,ink,muted,
    accent,blue,violet,pink,coral,yellow,green,aqua} };
}

export const themes = [
  palette('rapid', 'Rapid',
    ['#202124','#26272b','#303136','#254237','#47494f'],
    ['#ffffff','#e5e6e9','#b0b3bb'],
    ['#68e6a1','#82b9ff','#ba9dfc','#ff85b3','#ffa273','#e2f96b','#68e6a1','#64dfed']),
  palette('midnight', 'Midnight',
    ['#0f1529','#151e39','#21294c','#263764','#47558a'],
    ['#fbfbff','#e1e9ff','#aab9dc'],
    ['#76acff','#72d2ff','#bb9bff','#ff87cc','#ff967d','#ffdc63','#4ce99e','#54f4e3']),
  palette('lavender', 'Lavender',
    ['#231c31','#30243e','#3c2b50','#483561','#79599c'],
    ['#fff8ff','#f0e5ff','#cdbce6'],
    ['#d3a6ff','#92cbff','#beb4ff','#ff93c2','#ffb18f','#ffe58c','#8ee7aa','#6deade']),
  palette('ember', 'Ember',
    ['#251c21','#30212a','#422735','#552a2b','#875052'],
    ['#fff9ee','#ffe4d1','#dfb9aa'],
    ['#ff9b48','#70caff','#d898ff','#ff899c','#ffad8b','#ffdc54','#90e77b','#4de3c7']),
  palette('matcha', 'Matcha',
    ['#19231f','#213029','#323b2d','#31432d','#667c50'],
    ['#ffffea','#ecf5d2','#bdcfac'],
    ['#c5f56a','#8dceff','#d6aafb','#ff91aa','#ffac62','#ffe060','#72eda9','#5ce1d2']),
  palette('tokyo-night', 'Tokyo Night',
    ['#191a2b','#20233e','#2a2b49','#363560','#575c9a'],
    ['#f3edff','#cbd7ff','#abb9e9'],
    ['#c099ff','#7ebdff','#acacff','#ff80c3','#ff9e64','#ffdc70','#9ece6a','#2af5df']),
  palette('prism', 'Prism',
    ['#1b1b20','#242434','#302a48','#303f54','#615780'],
    ['#ffffff','#f2efff','#c4bed9'],
    ['#ffda45','#68bcff','#cb98ff','#ff80cc','#ff9071','#fff27b','#5af38f','#33f5ff']),
  palette('paper', 'Paper',
    ['#faf7ed','#f0eee3','#e8e4d7','#d7e3ef','#a49a87'],
    ['#191d30','#31324a','#535b68'],
    ['#373082','#1356a4','#742cb3','#ac164c','#a03606','#785200','#106139','#03625f']),
  palette('bubblegum', 'Bubblegum',
    ['#291c2c','#332139','#432742','#532d4a','#934c79'],
    ['#fff7fd','#ffe3f2','#e1bcd9'],
    ['#ff8bdf','#73d6ff','#cda4ff','#ff9aa6','#ffb370','#fff06e','#79edab','#50efdf']),
  palette('ocean', 'Ocean',
    ['#0c212d','#112c3c','#173754','#144354','#356b85'],
    ['#efffff','#d6f7fa','#a8cddf'],
    ['#48efff','#8cbaff','#beacff','#ff8ebc','#ff9d74','#fce26e','#60efaa','#5bf4ce']),
];

const rgb = hex => hex.slice(1).match(/../g).map(channel => parseInt(channel,16));
function mix(base, color, amount) {
  const fg = rgb(color);
  return '#' + rgb(base).map((v,i) => Math.round(v * (1 - amount) + fg[i] * amount).toString(16).padStart(2,'0')).join('');
}
const tint = (base, color) => mix(base, color, .12);

function luminance(hex) {
  const [r,g,b] = rgb(hex).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
}
export function contrast(a, b) {
  const [low,high] = [luminance(a),luminance(b)].sort((x,y) => x - y);
  return (high + .05) / (low + .05);
}

// The background slider moves every surface together, from -4 (darkest) to
// +4 (lightest). Moving away from the text only adds contrast, so those
// steps are large. Moving toward it uses small steps in the theme's own hue
// and lifts just the text colors that would drop below readable contrast.
export const backgroundLimit = 4;
const surfaces = ['page','rail','band','selected'];
const shifted = new Map();
export function withBackground(theme, level = 0) {
  if (!level) return theme;
  const id = theme.id + ':' + level;
  if (shifted.has(id)) return shifted.get(id);
  const base = theme.colors;
  const light = luminance(base.page) > luminance(base.ink);
  const away = light === level > 0;
  const pole = level > 0 ? '#ffffff' : '#000000';
  const target = away ? pole : mix(base.border, pole, .5);
  const step = Math.abs(level) * (away ? .2 : .04);
  const shift = (color, strength = 1) => mix(color, target, step * strength);
  // Raised bands and the selection move by a different amount than the page
  // so they stay visible. On a darkened light theme that means further.
  const [rail,band,selected] = light && !away ? [1,1.1,1.25] : [.95,.85,away ? .6 : .7];
  const c = { ...base, page:shift(base.page), rail:shift(base.rail,rail),
    band:shift(base.band,band), selected:shift(base.selected,selected), border:shift(base.border,away ? .4 : 1) };
  const readable = color => {
    const text = light ? '#000000' : '#ffffff';
    for (let amount = 0; amount < 1; amount += .02) {
      const next = mix(color, text, amount);
      if (surfaces.every(name => contrast(next, c[name]) >= 4.5) && contrast(next, tint(c.page, next)) >= 4.5) return next;
    }
    return text;
  };
  for (const name of Object.keys(base)) {
    if (!surfaces.includes(name) && name !== 'border') c[name] = readable(base[name]);
  }
  const result = { ...theme, colors:c, readable };
  shifted.set(id, result);
  return result;
}

export function themeTokens(theme) {
  const c = theme.colors;
  const readable = theme.readable || (color => color);
  const statusColors = {
    'needs-you': c.pink, inbox: c.pink, handoff: c.blue, working: c.blue, queued: c.muted,
    done: c.green, parked: c.yellow, shipped: c.green, dropped: c.muted, empty: c.muted,
    stopped: c.yellow, archived: c.muted,
  };
  if (theme.id !== 'rapid') Object.assign(statusColors, {
    queued:c.violet, handoff:c.coral, inbox:c.aqua, parked:c.yellow, stopped:c.coral, archived:c.violet,
  });
  const badgeColors = Object.fromEntries(Object.entries(statusColors).map(([k,v]) => [k,tint(c.page,v)]));
  if (theme.id === 'rapid' && !theme.readable) Object.assign(badgeColors, {
    working:'#25374d', queued:'#33353b', 'needs-you':'#4a2b3a', inbox:'#4a2b3a',
    done:'#203f31', shipped:'#203f31', stopped:'#443728', parked:'#443728',
    handoff:c.band, dropped:c.band, empty:c.band, archived:c.band,
  });
  const projects = theme.id === 'rapid' ? [c.green,readable('#2b82f6'),readable('#ff4281'),c.blue,c.pink] :
    [c.coral,c.blue,c.pink,c.green,c.yellow,c.violet,c.aqua];
  function projectColor(project) {
    let hash = 0;
    for (const ch of project) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return projects[hash % projects.length];
  }
  const nav = [c.green,c.pink,c.yellow,c.violet,c.blue,c.coral,c.aqua,c.violet,c.accent];
  return { c, colorful:theme.id !== 'rapid', nav, statusColors, badgeColors,
    storage:theme.id === 'rapid' ? readable('#92969e') : c.violet, priorityColors:[c.muted,c.pink,c.yellow,c.blue], projectColor };
}

export function activeTheme(state) {
  return themes[state.themeIndex] ?? themes.find(item => item.id === state.theme) ?? themes[0];
}

// What the screen shows: the active palette on the previewed or saved background.
export function displayTheme(state) {
  return withBackground(activeTheme(state), state.previewBackground ?? state.background);
}
