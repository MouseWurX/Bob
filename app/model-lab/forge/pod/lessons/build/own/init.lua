-- every plugin here is tested with this same start file: the project itself first, then the shared helper plugins
vim.opt.swapfile = false; vim.opt.shadafile = 'NONE'
local cwd = vim.fn.getcwd()
for name in vim.fs.dir('/own/pack') do vim.opt.runtimepath:append('/own/pack/' .. name) end
vim.opt.runtimepath:prepend(cwd)
package.path = cwd .. '/?.lua;' .. cwd .. '/?/init.lua;' .. cwd .. '/lua/?.lua;' .. cwd .. '/tests/?.lua;' .. package.path
vim.cmd('runtime plugin/plenary.vim')
