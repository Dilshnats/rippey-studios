import bpy
from pathlib import Path
bpy.ops.wm.read_factory_settings(use_empty=True)
for name,color in [("Manual",(0.08,0.45,0.28,1)),("Generated",(0.72,0.74,0.76,1))]:
    c=bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    for label,loc,scale in [("body",(0,0,1),(0.55,0.37,.85)),("head",(0,0,2.1),(.65,.48,.6))]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=8,location=loc)
        o=bpy.context.object
        o.name=name+"_"+label
        o.scale=scale
        for coll in list(o.users_collection):
            coll.objects.unlink(o)
        c.objects.link(o)
        m=bpy.data.materials.new(name+"_mat")
        m.diffuse_color=color
        o.data.materials.append(m)
bpy.ops.wm.save_as_mainfile(filepath=str(Path("test.blend").resolve()))
