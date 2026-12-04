"""Shared quant graph: every model's points on one chart.
Add rows to points.tsv (model, family, name, bpw, ppl_loss_pct, mean_kld, size_gb) and rerun:
  python plot_quants.py [--y ppl|kld] [--models "A,B"] [--out file.png]
bpw = bits of the squeezed weights (not whole file / params; big word tables skew that).
colour = method, marker = model. family: stock-imatrix, stock-plain, wick, wqh, q8, full (sets the marker; full = the BF16 brain at 0). Each model gets its own colour.
Points from different models/texts aren't directly comparable: compare the gap within a model."""
import argparse, csv, itertools
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
ap=argparse.ArgumentParser(); ap.add_argument("--y",default="ppl",choices=["ppl","kld"])
ap.add_argument("--models",default=""); ap.add_argument("--no-invert",action="store_true",help="small bits on the left (default: 16 on the left, squeezing more to the right)"); ap.add_argument("--show-wick",action="store_true",help="also draw WickTrim before the heal (hidden by default)"); ap.add_argument("--show-ref",action="store_true",help="also draw the old llama.cpp 7B chart (hidden by default)"); ap.add_argument("--data",default="points.tsv"); ap.add_argument("--out",default="quant-graph.png")
a=ap.parse_args(); col="ppl_loss_pct" if a.y=="ppl" else "mean_kld"
rows=[r for r in csv.DictReader(open(a.data),delimiter="\t") if r[col].strip()]
models=list(dict.fromkeys(r["model"] for r in rows)); 
if a.models: models=[m for m in models if m in a.models.split(",")]
if not a.show_ref: models=[m for m in models if not m.startswith("llama.cpp chart")]
# colour = method, so WQH always reads the same; marker and line = model
for r in rows:  # stock split by type: IQ types vs K and legacy types (Q8_0, Q6_K, Q4_K_M, Q4_0 ...)
    if r["family"]=="stock-imatrix": r["family"]="stock-iq" if "IQ" in r["name"].upper() else "stock-k"
FAM={"stock-k":("#1f77b4","stock K / legacy (Q*_K, Q*_0)"),"stock-iq":("#2ca02c","stock I-quant (IQ*)"),"stock-plain":("#7f7f7f","stock (no imatrix)"),"wick":("#bcbd22","WickTrim, no heal"),
     "wqh":("#9467bd","WQH (WickTrim + heal)"),"q8":("#ff7f0e","Q8 frame"),"full":("#000000","BF16 (full)")}
MARK=itertools.cycle([("o","-"),("s","--"),("D","-."),("^",":"),("v","-")])
fams=[f for f in FAM if f!="wick" or a.show_wick]
fig,(ax,axt)=plt.subplots(1,2,figsize=(14,7),dpi=150,gridspec_kw={"width_ratios":[3.2,1]})
for m in models:
    marker,ls=next(MARK)
    for fam in fams:
        c,lab=FAM[fam]
        pts=sorted([r for r in rows if r["model"]==m and r["family"]==fam],key=lambda r:float(r["bpw"]))
        if not pts: continue
        xs=[float(r["bpw"]) for r in pts]; ys=[float(r[col]) for r in pts]
        mk="*" if fam=="wqh" else "X" if fam=="full" else "P" if fam=="q8" else marker
        ax.plot(xs,ys,marker=mk,ls=ls if len(pts)>1 else "",color=c,ms=12 if mk=="*" else 7,mec="black",mew=.5,
                alpha=.5 if m.startswith("llama.cpp chart") else 1,label=f"{lab} · {m}" if len(models)>1 else lab)
        for r,x,y in zip(pts,xs,ys): ax.annotate(r["name"],(x,y),xytext=(5,3),textcoords="offset points",fontsize=7,color=c)
ax.set_yscale("symlog",linthresh=0.1 if a.y=="ppl" else 0.001); ax.set_xlabel("bits per weight (squeezed weights)")
ax.set_ylabel("PPL(Q)/PPL(full) − 1 (%)" if a.y=="ppl" else "mean KLD vs full model")
ax.grid(True,which="both",alpha=.2)
if not a.no_invert: ax.set_xlim(16.8,0)
ax.legend(fontsize=7,loc="upper left" if not a.no_invert else "upper right",framealpha=.9)
ax.set_title(("Perplexity Scoring" if a.y=="ppl" else "KLD Drift Scoring")+f" · {', '.join(models)}\nlower and further right is better",fontsize=11)
# the size legend: every quant drawn, its bits per weight and file size
shown=[r for r in rows if r["model"] in models and r["family"] in fams]
shown.sort(key=lambda r:-float(r["bpw"]))
axt.axis("off"); axt.set_title("Quant sizes",fontsize=9)
cell=[[r["name"],f'{float(r["bpw"]):.2f}',(r.get("size_gb") or "").strip() or "–"]+([r["model"][:18]] if len(models)>1 else []) for r in shown]
if cell:
    t=axt.table(cellText=cell,colLabels=["quant","bits","GB"]+(["model"] if len(models)>1 else []),loc="upper center",cellLoc="left")
    t.auto_set_font_size(False); t.set_fontsize(7.5); t.scale(1,1.25)
    for i,r in enumerate(shown,1): t[i,0].get_text().set_color(FAM[r["family"]][0])
fig.tight_layout(); fig.savefig(a.out); print("wrote",a.out)
