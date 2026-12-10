# Re-saves a .blend so it carries no local absolute path (published repo hygiene, phase 10).
# Usage: blender -b --factory-startup --python art/blend_clean.py -- art/<name>.blend
# Opens without UI, makes packed-image paths relative, empties file-browser directories (whose fixed
# buffers Blender writes whole, so they are filled first), then saves compressed. Unused data is dropped.
import bpy, sys
path = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.open_mainfile(filepath=path, load_ui=False)
for img in bpy.data.images:
    for pf in getattr(img, 'packed_files', []):
        try:
            pf.filepath = img.filepath_raw
        except Exception as e:
            print('cannot set', e)
# File browser panels (the Shading workspace has one) remember their last directory: clear it.
for scr in bpy.data.screens:
    for area in scr.areas:
        for sp in area.spaces:
            if sp.type == 'FILE_BROWSER' and sp.params:
                # The field is a fixed char buffer written whole: fill it first so no old byte survives.
                for v in ('/' + '_' * 760 + '/', '//'):
                    sp.params.directory = v.encode() if isinstance(sp.params.directory, bytes) else v
bpy.ops.wm.save_mainfile(filepath=path, compress=True)
print('saved', path)
