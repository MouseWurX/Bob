import json,sys
from http.server import BaseHTTPRequestHandler,HTTPServer
n={'i':0}
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['content-length'])))
        tools=[t['function']['name'] for t in b.get('tools',[])]
        open(sys.argv[2],'a').write(json.dumps({'i':n['i'],'tools':tools,'last':b['messages'][-1]})[:3000]+'\n')
        n['i']+=1
        cwd=sys.argv[3]
        if n['i']==1:
            msg={'role':'assistant','content':'','tool_calls':[{'id':'c1','type':'function','function':{'name':'run_command','arguments':json.dumps({'cmd':'cp','args':['in.txt','out.txt'],'cwd':cwd,'why':'copy'})}}]}
        else:
            msg={'role':'assistant','content':'Done: copied in.txt to out.txt.'}
        r=json.dumps({'choices':[{'message':msg,'finish_reason':'stop'}],'usage':{'prompt_tokens':1,'completion_tokens':1}}).encode()
        self.send_response(200);self.send_header('content-type','application/json');self.send_header('content-length',str(len(r)));self.end_headers();self.wfile.write(r)
HTTPServer(('0.0.0.0',int(sys.argv[1])),H).serve_forever()
