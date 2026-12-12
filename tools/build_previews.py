"""Blender --background --factory-startup --python tools/build_previews.py.

Build the small, fully rotatable first view from the finished web assets.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import bpy

PUBLIC = Path(__file__).resolve().parents[1] / "public"
OUT = PUBLIC / "previews"


def downsize(image, limit):
    width, height = image.size
    factor = min(1, limit / max(width, height))
    if factor < 1:
        image.scale(max(1, round(width * factor)), max(1, round(height * factor)))


def import_exhibit(path):
    previous = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    objects = set(bpy.data.objects) - previous
    parent = bpy.data.objects.new("preview_" + path.stem, None)
    bpy.context.scene.collection.objects.link(parent)
    for obj in objects:
        if obj.parent is None:
            obj.parent = parent
    meshes = [obj for obj in objects if obj.type == 'MESH']
    faces = sum(len(obj.data.polygons) for obj in meshes)
    # A proportional budget alone collapses the separate posts, strap and
    # narrow collar before the close-up mesh has arrived.
    minimum = 140 if path.stem in ("jia","yongzhong") else 30
    for obj in meshes:
        count = len(obj.data.polygons)
        target = max(minimum, round(1450 * count / max(1, faces)))
        if obj.name.startswith("Yongzhong · mei"):
            target = max(target, 36 * 28)
        if count <= target:
            continue
        decimate = obj.modifiers.new("Distant silhouette", 'DECIMATE')
        decimate.ratio = target / count
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=decimate.name)


def main():
    if not bpy.app.background:
        raise RuntimeError("Run this exporter in a separate background Blender process.")
    OUT.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for path in sorted((PUBLIC / "models").glob("*.glb")):
        if path.stem != "museum":
            import_exhibit(path)
    # The glTF exporter reuses a packed image's original bytes. Give it the
    # reduced file itself so an imported 2K texture cannot leak into the preview.
    with TemporaryDirectory() as directory:
        reduced = {}
        for material in bpy.data.materials:
            if not material.node_tree:
                continue
            nodes = material.node_tree.nodes
            for node in list(nodes):
                if node.type == 'NORMAL_MAP':
                    nodes.remove(node)
                elif node.type == 'TEX_IMAGE' and node.image:
                    image = node.image
                    alpha = node.outputs['Alpha'].is_linked
                    key = (image, alpha)
                    if key not in reduced:
                        downsize(image, 384)
                        image.file_format = 'PNG' if alpha else 'JPEG'
                        suffix = ".png" if alpha else ".jpg"
                        image.filepath_raw = str(Path(directory) / (str(len(reduced)) + suffix))
                        image.save()
                        reduced[key] = bpy.data.images.load(image.filepath_raw)
                    node.image = reduced[key]
        bpy.ops.export_scene.gltf(filepath=str(OUT / "objects.glb"), export_format='GLB',
                                  export_extras=True, export_animations=False)
    for path in sorted((PUBLIC / "paintings").glob("*.webp")):
        image = bpy.data.images.load(str(path))
        downsize(image, 512)
        image.file_format = 'JPEG'
        image.filepath_raw = str(OUT / (path.stem + ".jpg"))
        image.save()


if __name__ == "__main__":
    main()
