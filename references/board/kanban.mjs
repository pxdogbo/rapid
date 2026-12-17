import {createElement as h} from 'react';
import {Box} from 'ink';
import wrap from 'wrap-ansi';
import {age,clean,displayStatus,plain} from './format.mjs';
import {boardColumns,states,views} from './model.mjs';

const line = (props,...children) => h(Box,{height:1,flexShrink:0,overflow:'hidden',...props},...children);
const fluid = child => h(Box,{flexGrow:1,flexBasis:0,minWidth:0,overflow:'hidden'},child);

function card(row, selected, size, width, color, style, target) {
  const {c,label,muted} = style;
  const question = row.notes.find(note => note.status === 'needs-you')?.reason;
  const title = plain((row.status === 'needs-you' && question) || row.title);
  const lines = wrap(clean(title),width-3,{hard:true}).split('\n');
  const mark = row.pinned ? '★ ' : row.priority ? 'P'+row.priority+' ' : '';
  return h(Box,{key:row.id,ref:target(row.id),height:size,flexDirection:'column',flexShrink:0,
    backgroundColor:selected ? c.selected : c.band,paddingRight:1,overflow:'hidden'},
    line({},label(selected ? '› ' : '  ',color,true),label(mark,c.yellow,true),
      fluid(label(row.slug,c.white,true)),muted(' '+age(row.updated))),
    h(Box,{height:size-2,paddingLeft:2,flexDirection:'column',overflow:'hidden'},
      lines.slice(0,size-2).map((text,i) => line({key:i},
        label(text+(i === size-3 && lines.length > size-2 ? '…' : ''),selected ? c.white : c.ink)))),
    line({paddingLeft:2},fluid(label((row.stale ? '! ' : '')+row.host,row.stale ? c.yellow : c.aqua)),
      label(' '+(row.unread ? '◆ '+row.unread : states[displayStatus(row)][0]),color),
      size >= 4 && muted(' '+row.progress)));
}

export function Kanban({data,width,height,style,target}) {
  const {current,state,lanes,entries} = data;
  const {c,label,muted} = style;
  const slots = Math.max(1,Math.floor(width/26));
  // Leave room for empty stages on wide project overviews. Keyboard movement
  // always skips them, and a narrow pane favors columns with actual cards.
  const overview = boardColumns.map(([title,tone,icon],i) =>
    lanes.find(lane => lane.title === title) || (i < 4 ? {title,tone,icon,rows:[]} : null)).filter(Boolean);
  const columns = [0,3].includes(state.view) && slots >= overview.length ? overview : lanes;
  const active = Math.max(0,columns.findIndex(lane => lane.rows.includes(current)));
  const visible = Math.min(columns.length,slots);
  const first = Math.max(0,Math.min(active-Math.floor(visible/2),columns.length-visible));
  const size = height >= 12 ? 4 : 3;
  const capacity = Math.max(1,Math.floor((height-2)/(size+1)));
  const window = columns.slice(first,first+visible);
  return h(Box,{width,height,flexDirection:'column',overflow:'hidden'},
    line({paddingX:1},label('Kanban  ',c.accent,true),fluid(muted(views[state.view]+' · '+entries.length)),
      visible < columns.length && width >= 62 && columns.map((lane,i) =>
        line({key:lane.title},label(lane.icon+lane.rows.length+'  ',c[lane.tone],i === active))),
      visible < columns.length && label('‹ '+(active+1)+'/'+columns.length+' ›',c.aqua)),
    !entries.length ? line({paddingLeft:1},muted('No sessions in this view')) :
    h(Box,{height:height-1,columnGap:1},window.map((lane,i) => {
      const laneWidth = Math.floor((width+1)*(i+1)/visible)-Math.floor((width+1)*i/visible)-1;
      const color = c[lane.tone];
      const index = lane.rows.indexOf(current);
      const top = Math.max(0,Math.min(index-Math.floor(capacity/2),lane.rows.length-capacity));
      const focused = i+first === active;
      return h(Box,{key:lane.title,flexDirection:'column',width:laneWidth,
        backgroundColor:c.rail,overflow:'hidden'},
        line({paddingX:1,backgroundColor:focused ? c.selected : c.rail},
          label(lane.icon+' ',color,true),fluid(label(lane.title,color,true)),
          label((focused && lane.rows.length > capacity ? (index+1)+'/' : '')+lane.rows.length,c.white,true)),
        line({},label((focused ? '━' : '─').repeat(laneWidth),color)),
        !lane.rows.length && line({paddingLeft:2},muted('No sessions')),
        lane.rows.slice(top,top+capacity).map((row,j) =>
          h(Box,{key:row.id,marginTop:j ? 1 : 0,flexDirection:'column',flexShrink:0},
            card(row,row === current,size,laneWidth,color,style,target))));
    })));
}
