-- Load from Rex's init.lua with require("rapid_dash"). The key is resolved
-- by Rex before it reaches Claude, Codex or the shell.
local home = os.getenv("HOME")
local board = home .. "/Developer/rapid/references/board/board.mjs"
local node = "/opt/homebrew/bin/node"
local label = "Rapid Dash"

local function toggle(ctx)
  local sid, anchor = ctx.session_id, ctx.block_id
  if not sid or not anchor then error("Focus a Rex pane first", 0) end
  local blocks = rex.call("session.list_blocks", {session_id = sid}).blocks
  local window
  for _, b in ipairs(blocks) do
    if b.block_id == anchor then window = b.window_id break end
  end
  if not window then error("The selected tab is no longer open", 0) end

  for _, b in ipairs(blocks) do
    if b.window_id == window and b.label == label then
      -- A title alone is not proof this is Dash. Never type into a chat
      -- or close another process that happens to be named Rapid Dash.
      local p = rex.call("block.method", {
        session_id = sid, block_id = b.block_id, method = "process",
      })
      if not p.child or p.child.name ~= "node" or p.child.script ~= board
          or not p.foreground or p.foreground.pid ~= p.child.pid then
        error("The pane named Rapid Dash is running something else", 0)
      end
      return rex.call("block.close", {
        session_id = sid, block_id = b.block_id, keep_last = true, undoable = false,
      })
    end
  end

  return rex.call("session.new_split", {
    session_id = sid, anchor_id = anchor, direction = "horizontal", side = "after",
    ratio = 0.52, focus = false,
    layout = {block = {
      flavor = "com.superlogical.terminal.shell", label = label,
      options = {shell = "none", login = false, command = {node, board}, cwd = home,
        path_prepend = {"/opt/homebrew/bin", "/usr/local/bin", home .. "/.local/bin"}},
    }},
  })
end

rex.action{
  name = "rapid_dash", title = "Toggle Rapid Dash", category = "Projects",
  description = "Open or close Rapid Dash on the right of this tab.",
  run = toggle,
}
rex.bind("ctrl+alt+left", "rapid_dash")
