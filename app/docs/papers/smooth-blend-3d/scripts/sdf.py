"""Tiny smooth-blend (signed distance) kit: shapes + blends + cuts -> mesh.
A model writes a list of steps; this turns it into a mesh with colours."""
import numpy as np
from skimage import measure

def _v(a): return np.asarray(a, float)

# ---- shapes: each returns f(P) -> distance (P is N x 3) ----
def sphere(c, r):
    c=_v(c); return lambda P: np.linalg.norm(P-c,axis=1)-r
def ellipsoid(c, radii):
    c=_v(c); r=_v(radii)
    def f(P):
        q=(P-c)/r; k0=np.linalg.norm(q,axis=1); k1=np.linalg.norm(q/r,axis=1)
        return k0*(k0-1)/np.maximum(k1,1e-9)
    return f
def box(c, size, round=0.0):
    c=_v(c); h=_v(size)/2-round
    def f(P):
        q=np.abs(P-c)-h
        return np.linalg.norm(np.maximum(q,0),axis=1)+np.minimum(q.max(axis=1),0)-round
    return f
def capsule(a, b, r, r2=None):
    """Rod from a to b, radius r at a, r2 at b (cone-ish if different)."""
    a=_v(a); b=_v(b); r2=r if r2 is None else r2; ba=b-a; L=ba@ba
    def f(P):
        h=np.clip(((P-a)@ba)/L,0,1)
        return np.linalg.norm(P-a-np.outer(h,ba),axis=1)-(r+(r2-r)*h)
    return f
def cylinder(a, b, r):
    """Flat-ended cylinder from a to b (exact, for holes and pins)."""
    a=_v(a); b=_v(b); ba=b-a; L=np.sqrt(ba@ba); u=ba/L
    def f(P):
        t=(P-a)@u; rad=np.linalg.norm(P-a-np.outer(t,u),axis=1)
        d=np.stack([rad-r, np.abs(t-L/2)-L/2],1)
        return np.linalg.norm(np.maximum(d,0),axis=1)+np.minimum(d.max(axis=1),0)
    return f
def torus(c, R, r, axis='z'):
    c=_v(c); ax={'x':0,'y':1,'z':2}[axis]; o=[i for i in range(3) if i!=ax]
    def f(P):
        q=P-c; return np.sqrt((np.linalg.norm(q[:,o],axis=1)-R)**2+q[:,ax]**2)-r
    return f

# ---- blends ----
def smin(a,b,k):
    if k<=0: return np.minimum(a,b)
    h=np.clip(0.5+0.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def smax(a,b,k): return -smin(-a,-b,k)

def build(steps, bounds, step=0.5, mirror_x=False):
    """steps: list of dicts {op: add|cut|keep|paint, shape: f, blend: k, colour: (r,g,b)}.
    Returns verts, faces, per-vertex colours."""
    lo=_v(bounds[0]); hi=_v(bounds[1])
    axes=[np.arange(lo[i],hi[i]+step,step) for i in range(3)]
    G=np.stack(np.meshgrid(*axes,indexing='ij'),-1); shp=G.shape[:3]; P=G.reshape(-1,3)
    Q=P.copy()
    if mirror_x: Q[:,0]=np.abs(Q[:,0])
    d=np.full(len(P),1e9); cols=[]; owner=np.full(len(P),-1)
    for i,s in enumerate(steps):
        sd=s['shape'](Q); k=s.get('blend',0)
        if s['op']=='add':
            d=smin(sd,d,k); cols.append(s.get('colour',(0.7,0.7,0.7)))
        elif s['op']=='cut': d=smax(d,-sd,k); cols.append(None)
        elif s['op']=='keep': d=smax(d,sd,k); cols.append(None)
        elif s['op']=='paint': cols.append(None)   # colour only, no shape change
        s['_sd']=sd
    v,f,_,_=measure.marching_cubes(d.reshape(shp),0.0,spacing=(step,)*3)
    v+=lo
    tri=v[f]; area=np.linalg.norm(np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]),axis=1); f=f[area>1e-12]   # drop zero-size triangles
    # colour: nearest added shape at each vertex (later shapes win ties = painted on top)
    Vq=v.copy()
    if mirror_x: Vq[:,0]=np.abs(Vq[:,0])
    best=np.full(len(v),1e9); vc=np.zeros((len(v),3))
    for s,c in zip(steps,cols):
        if c is None: continue
        sd=s['shape'](Vq); m=sd<=best+1e-6
        if 'paint' in s: m=sd<s['paint']   # paint: colour anything within this distance
        vc[m]=c; best=np.where(m,np.minimum(sd,best),best)
    for s in steps:   # paint steps: colour every surface point inside the shape
        if s['op']=='paint': vc[s['shape'](Vq)<0]=s['colour']
    return v, f[:, ::-1].copy(), vc
