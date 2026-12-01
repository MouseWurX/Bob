# 1 Dec 2026 (WickTrim canary: all 27 calibration chats refused): calib_text renders the head through Bob's real Qwen3.5
# template, which refuses a chat with no user turn. run-wicktrim-test.js runs this when jinja2 is installed.
import json, sys
sys.path.insert(0, sys.argv[1])
import jinja2
from jinja2.sandbox import ImmutableSandboxedEnvironment
import calib_text as C
env = ImmutableSandboxedEnvironment(trim_blocks=True, lstrip_blocks=True, extensions=["jinja2.ext.loopcontrols"])
def rx(m): raise jinja2.exceptions.TemplateError(m)
env.globals["raise_exception"] = rx
env.filters["tojson"] = lambda x, ensure_ascii=False, indent=None, separators=None, sort_keys=False: json.dumps(x, ensure_ascii=ensure_ascii, indent=indent, separators=separators, sort_keys=sort_keys)
T = env.from_string(open(sys.argv[2]).read())
class Tok:
    def apply_chat_template(self, msgs, tools=None, tokenize=False, add_generation_prompt=False):
        return T.render(messages=msgs, tools=tools, add_generation_prompt=add_generation_prompt, bos_token="", eos_token="<|im_end|>")
tools = [{"type": "function", "function": {"name": "read_file", "description": "Read a file", "parameters": {"type": "object", "required": ["path"], "properties": {"path": {"type": "string"}}}}}]
chat = {"tools": tools, "messages": [{"role": "system", "content": "You are Bob."}, {"role": "user", "content": "Read notes.txt"},
        {"role": "assistant", "content": "", "tool_calls": [{"id": "c0", "type": "function", "function": {"name": "read_file", "arguments": "{\"path\": \"notes.txt\"}"}}]},
        {"role": "tool", "tool_call_id": "c0", "content": "hello"}],
        "reply": {"content": "It says hello.", "reasoning_content": "Easy."}}
try:
    Tok().apply_chat_template([{"role": "system", "content": "x"}]); print("system-only renders")
except Exception as e: print("system-only refused:", e)
full, head, prefix = C.render(Tok(), chat)
h, t, start = C.split(full, head, prefix)
print("head ends:", repr(head[-40:])); print("chat starts:", repr(t[:30])); print("reply at:", repr(t[start:start+40]) if start >= 0 else start)
assert full.startswith(head) and head and start >= 0 and "It says hello" in t[start:]
# a reply with a tool call
chat["reply"] = {"content": "", "tool_calls": [{"function": {"name": "read_file", "arguments": "{\"path\": \"b.txt\"}"}}]}
full, head, prefix = C.render(Tok(), chat); h, t, start = C.split(full, head, prefix); assert start >= 0 and "b.txt" in t[start:]
print("OK")
