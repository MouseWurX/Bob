# CPU dry run of trl_selftest.py (3 Dec, after a self-test crash cost a rental): the "CUDA" side is the torch path, so every
# line of main() runs without a card. Run before sending a kit: python3 trl_selftest_cpu.py --tiles 16 --bits 1,2,3,4,5,6 --tune /tmp/t.json --tune-tiles 16
import sys, os, types, torch
T=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,T)
import trl_quant as Q
shim=types.ModuleType("trl_cuda"); shim.VARIANTS={0:"torch"}
shim.module=lambda: None
def viterbi(X,k,start=None,v=0,**kw):
    os.environ["TRL_TORCH"]="1"
    try: return Q.viterbi(X,k,Q.GRID.to(X.device),start=start) if start is not None else Q.viterbi(X,k,Q.GRID.to(X.device))
    finally: del os.environ["TRL_TORCH"]
def quantize_tiles(X,k,grid):
    os.environ["TRL_TORCH"]="1"
    try: return Q.quantize_tiles(X,k)
    finally: del os.environ["TRL_TORCH"]
shim.viterbi=viterbi; shim.quantize_tiles=quantize_tiles; sys.modules["trl_cuda"]=shim
torch.cuda.is_available=lambda: True; torch.cuda.get_device_name=lambda i: "cpu-dry-run"; torch.cuda.synchronize=lambda: None
_to=torch.Tensor.to
torch.Tensor.to=lambda self,*a,**k: _to(self,*["cpu" if x=="cuda:0" else x for x in a],**k)
src=open(f"{T}/trl_selftest.py").read().replace('dev = "cuda:0"','dev = "cpu"')
sys.argv=["trl_selftest.py"]+sys.argv[1:]
g={"__name__":"__main__","__file__":f"{T}/trl_selftest.py"}; exec(compile(src,"trl_selftest.py","exec"),g)
