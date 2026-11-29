# stand-in for the editor's unreal module (only what Bob's scripts use)
class Vector:
    def __init__(s,x=0,y=0,z=0): s.x,s.y,s.z=x,y,z
    def __add__(s,o): return Vector(s.x+o.x,s.y+o.y,s.z+o.z)
    def __eq__(s,o): return isinstance(o,Vector) and (s.x,s.y,s.z)==(o.x,o.y,o.z)
class Rotator:
    def __init__(s,roll=0,pitch=0,yaw=0): s.roll,s.pitch,s.yaw=roll,pitch,yaw
class _Cls:
    def __init__(s,n): s.n=n
    def get_name(s): return s.n
class Asset:
    def __init__(s,p): s.p=p
    def get_path_name(s): return s.p+'.'+s.p.split('/')[-1]
class StaticMeshComponent:
    def __init__(s,mesh): s.static_mesh=mesh; s.mats=[None]
    def get_materials(s): return s.mats
    def set_material(s,i,m): s.mats[i]=m
class LinearColor:
    def __init__(s,r=0,g=0,b=0,a=1): s.r,s.g,s.b,s.a=r,g,b,a
class LightComponent:
    def __init__(s): s.intensity,s.light_color=5000.0,LinearColor(1,1,1,1)
    def set_intensity(s,v): s.intensity=v
    def set_light_color(s,c): s.light_color=c
class Actor:
    def __init__(s,label,cls,loc,rot,mesh=None): s.label,s.cls,s.loc,s.rot,s.sc=label,cls,loc,rot,Vector(1,1,1); s.comp=StaticMeshComponent(mesh) if mesh else None; s.light=LightComponent() if cls.endswith('Light') else None; s.folder=''
    def get_actor_bounds(s,only_colliding):
        # the engine's basic shapes are 100 cm boxes (the plane is 100 x 100 x 0); lights have no size
        if not s.comp: return Vector(0,0,0), Vector(0,0,0)
        h=0 if s.comp.static_mesh.p.endswith('Plane') else 50
        return s.loc, Vector(50*s.sc.x,50*s.sc.y,h*s.sc.z)
    def get_folder_path(s): return s.folder
    def set_folder_path(s,f): s.folder=str(f)
    def get_actor_label(s): return s.label
    def set_actor_label(s,l): s.label=l
    def get_class(s): return _Cls(s.cls)
    def get_actor_location(s): return s.loc
    def set_actor_location(s,v,a,b): s.loc=v
    def get_actor_rotation(s): return s.rot
    def set_actor_rotation(s,r,a): s.rot=r
    def get_actor_scale3d(s): return s.sc
    def set_actor_scale3d(s,v): s.sc=v
    def get_component_by_class(s,c): return s.light if c is LightComponent else s.comp
LEVEL=[Actor('Floor','StaticMeshActor',Vector(0,0,0),Rotator(),Asset('/Engine/BasicShapes/Plane'))]
class EditorActorSubsystem:
    def get_all_level_actors(s): return list(LEVEL)
    def get_selected_level_actors(s): return LEVEL[:1]
    def spawn_actor_from_object(s,o,loc,rot): a=Actor(o.p.split('/')[-1],'StaticMeshActor',loc,rot,o); LEVEL.append(a); return a
    def spawn_actor_from_class(s,c,loc,rot): a=Actor(c.__name__,c.__name__,loc,rot); LEVEL.append(a); return a
    def destroy_actor(s,a): LEVEL.remove(a)
class World:
    def get_name(s): return 'Main'
class UnrealEditorSubsystem:
    def get_editor_world(s): return World()
class LevelEditorSubsystem:
    saved=0
    def save_current_level(s): LevelEditorSubsystem.saved+=1
def get_editor_subsystem(c): return c()
ASSETS={}
class EditorAssetLibrary:
    @staticmethod
    def load_asset(p): return ASSETS.get(p) or (Asset(p) if p.startswith('/Engine/') or p in ('/Game/M_Red',) else None)
    @staticmethod
    def does_asset_exist(p): return p in ASSETS
class MaterialInstanceConstant(Asset):
    def __init__(s,p): Asset.__init__(s,p); s.parent=None; s.vectors={}
class MaterialInstanceConstantFactoryNew: pass
class MaterialEditingLibrary:
    @staticmethod
    def set_material_instance_parent(mi,parent): mi.parent=parent
    @staticmethod
    def set_material_instance_vector_parameter_value(mi,name,c): mi.vectors[name]=(c.r,c.g,c.b,c.a); return True
class MathLibrary:
    @staticmethod
    def find_look_at_rotation(start,target):
        import math
        dx,dy,dz=target.x-start.x,target.y-start.y,target.z-start.z
        return Rotator(0,math.degrees(math.atan2(dz,math.hypot(dx,dy))),math.degrees(math.atan2(dy,dx)))
class PointLight: pass
class SkyLight: pass
class SpotLight: pass
class DirectionalLight: pass
class RectLight: pass
class CameraActor: pass
class PlayerStart: pass
class ScopedEditorTransaction:
    def __init__(s,t): pass
    def __enter__(s): return s
    def __exit__(s,*a): return False
class AssetImportTask:
    def __init__(s): s.p={}
    def set_editor_property(s,k,v): s.p[k]=v
    def get_editor_property(s,k): return ['/Game/Bob/'+s.p['filename'].split('/')[-1].split('.')[0]] if k=='imported_object_paths' else s.p.get(k)
class _Tools:
    def import_asset_tasks(s,t): pass
    def create_asset(s,name,folder,cls,factory):
        a=cls(folder.rstrip('/')+'/'+name); ASSETS[a.p]=a; return a
class AssetToolsHelpers:
    @staticmethod
    def get_asset_tools(): return _Tools()
