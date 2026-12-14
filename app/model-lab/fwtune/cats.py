import json,re,collections
def body(x): return json.dumps([m for m in x['messages'] if m.get('role')!='system'])
def topic(x):
    b=body(x); src=json.dumps(x.get('source')); repo=x.get('repo') if isinstance(x.get('repo'),dict) else {}
    if x.get('job')=='mail': return 'mail'
    if x.get('job')=='blender' or 'blender' in src or 'bpy.' in b: return 'blender'
    if re.search(r'\.uproject|UCLASS|UPROPERTY|Unreal Engine|UE5|\bUnreal\b',b): return 'unreal'
    if str(repo.get('name','')).startswith('rust-practice') or re.search(r'\.rs\b|cargo ',b): return 'rust'
    if re.search(r'\.(cpp|hpp|cc)\b|#include',b): return 'cpp'
    if re.search(r'\.java\b|public static void main',b): return 'java'
    if re.search(r'\.(js|mjs|ts)\b|\bnode |\bnpm ',b): return 'js'
    return None
