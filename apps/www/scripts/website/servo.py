"""Render the fictional SV-750 listed in the operations demo.

blender --background --factory-startup --python servo.py -- output.webp
"""
import sys
from math import cos, pi, sin

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.world = bpy.data.worlds.new("Studio")
scene.world.use_nodes = True
environment = scene.world.node_tree.nodes.get("Background")
environment.inputs[0].default_value = (.78, .83, .91, 1)
environment.inputs[1].default_value = .27


def finish(name, srgb, roughness, metallic):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    rgb = tuple((int(srgb[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return material


black = finish("Anodised housing", "21242A", .29, .72)
charcoal = finish("End cap", "30343D", .26, .54)
rib = finish("Cooling fins", "343A44", .25, .75)
aluminium = finish("Milled plate", "C4C8CE", .29, .84)
nickel = finish("Nickel", "9BA0A8", .21, .94)
steel = finish("Steel", "DDDFE2", .17, .94)
chrome = finish("Output shaft", "777D83", .22, .89)
oxidised = finish("Fasteners", "4F535A", .28, .9)
rubber = finish("Seal", "0F1014", .5, .05)
blue = finish("Index", "5065DB", .27, .38)
pin = finish("Contacts", "D4B084", .26, .82)
along_x = (0, pi / 2, 0)
upright = (0, 0, 0)


def surface(obj, material, bevel):
    if material:
        obj.data.materials.append(material)
    if bevel:
        rounding = obj.modifiers.new("Edge", "BEVEL")
        rounding.width = bevel
        rounding.segments = 4
        rounding.limit_method = "ANGLE"
        rounding.harden_normals = True
        obj.modifiers.new("Surface normals", "WEIGHTED_NORMAL")
    return obj


def box(location, dimensions, material=None, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return surface(obj, material, bevel)


def cylinder(location, radius, length, material=None, bevel=0, axis=along_x, sides=80):
    bpy.ops.mesh.primitive_cylinder_add(
        location=location, radius=radius, depth=length, vertices=sides, rotation=axis
    )
    obj = bpy.context.object
    for polygon in obj.data.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4 and sides > 12
    return surface(obj, material, bevel)


def bore(body, cutter):
    bpy.context.view_layer.objects.active = body
    modifier = body.modifiers.new("Bore", "BOOLEAN")
    modifier.operation = "DIFFERENCE"
    modifier.object = cutter
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.data.objects.remove(cutter, do_unlink=True)


def stud(x, y, z, radius):
    cylinder((x, y, z), radius, .12, oxidised, .025)
    cylinder((x - .062, y, z), radius * .59, .018, rubber, sides=6)


# Extruded body, encoder cover and gaskets. One unit represents ten millimetres.
box((5.52, 0, 0), (9.5, 7.15, 7.15), black, .78)
for sign in (-1, 1):
    for i in range(-5, 6):
        recess = abs(i) * .023
        box((5.52, sign * (3.77 - recess), i * .56), (9.4, .58, .195), rib, .075)
        box((5.52, i * .56, sign * (3.77 - recess)), (9.4, .195, .58), rib, .075)
    for edge in (-1, 1):
        cylinder((5.51, 3.28 * sign, 3.28 * edge), .45, 9.55, black, .04)
box((10.36, 0, 0), (.28, 7.9, 7.9), rubber, .12)
box((11.78, 0, 0), (2.65, 7.82, 7.82), charcoal, .57)
box((13.09, 0, 0), (.18, 6.97, 6.97), black, .085)
box((10.79, 0, 0), (.11, 7.91, 7.91), rib, .05)
box((11.75, -3.916, .18), (1.63, .055, 3.98), black, .025)
box((11.75, -3.96, 1.77), (1.35, .038, .27), blue, .016)

# Mounting face, register and keyed output shaft.
plate = box((.4, 0, 0), (.84, 8, 8))
for s in (-1, 1):
    for t in (-1, 1):
        y, z = 3.22 * s, 3.22 * t
        bore(plate, cylinder((.4, y, z), .351, 2))
        bore(plate, cylinder((-.031, y, z), .512, .235))
        cylinder((.071, y, z), .449, .052, oxidised, .02)
        stud(.024, y, z, .358)
        stud(-.014, 3.51 * s, 1.95 * t, .2)
surface(plate, aluminium, .095)
for x, radius, length, material in [
    (-.095, 3.5, .17, nickel), (-.238, 3.47, .24, aluminium),
    (-.36, 2.64, .063, oxidised), (-.41, 2.54, .23, steel),
    (-.542, 2.22, .083, nickel), (-.61, 1.67, .3, black),
    (-.758, 1.47, .08, rubber), (-.809, 1.2, .14, nickel),
]:
    cylinder((x, 0, 0), radius, length, material, .026)
for i in range(6):
    angle = pi * (i / 3 + .16)
    stud(-.378, 3.06 * cos(angle), 3.06 * sin(angle), .18)
shaft = cylinder((-2.35, 0, 0), .95, 3.42)
bore(shaft, cylinder((-4.03, 0, 0), .28, .62))
bore(shaft, box((-2.76, -.92, 0), (2.24, .26, .5)))
surface(shaft, chrome, .075)
cylinder((-4.011, 0, 0), .258, .018, rubber, .006)
box((-2.76, -.964, 0), (2.16, .298, .47), nickel, .055)

# Separate power and feedback sockets.
for x, radius in [(6.33, 1.02), (9.71, .84)]:
    box((x, 0, 3.97), (2.94, 3, .46), black, .14)
    for sign in (-1, 1):
        for side in (-1, 1):
            cylinder((x + sign * 1.15, side * 1.18, 4.2), .135, .12, nickel, .023, upright)
    cylinder((x, 0, 4.32), radius * 1.24, .27, oxidised, .045, upright, 6)
    cylinder((x, 0, 4.56), radius, .4, black, .04, upright)
    cylinder((x, 0, 4.86), radius, .27, nickel, .025, upright)
    for i in range(5):
        cylinder((x, 0, 5 + .104 * i), .942 * radius, .081, steel, .028, upright)
    cylinder((x, 0, 5.29), .86 * radius, .64, nickel, .021, upright)
    cylinder((x, 0, 5.615), .743 * radius, .026, rubber, .008, upright)
    for i in range(6):
        a = i * pi / 3
        cylinder((x + radius * .51 * cos(a), radius * .51 * sin(a), 5.64), .088, .042, pin, .01, upright)


def point(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def softbox(location, width, height, watts, color):
    bpy.ops.object.light_add(type="AREA", location=location)
    source = bpy.context.object
    source.data.shape = "RECTANGLE"
    source.data.size = width
    source.data.size_y = height
    source.data.energy = watts
    source.data.color = color
    point(source, (4, 0, 0))


softbox((-4, -10, 15), 14, 7, 3300, (1, .99, .97))
softbox((10, 10, 12), 14, 3, 4250, (.78, .87, 1))
softbox((-10, 9, -4), 9, 4, 2050, (.9, .92, 1))
softbox((5, -12, -6), 15, 2, 950, (.65, .76, 1))
softbox((18, -6, 8), 6, 3, 2000, (1, 1, 1))
softbox((-16, -3, 7), 12, 1.7, 1200, (.92, .95, 1))

bpy.ops.object.camera_add(location=(-17, -29, 12))
scene.camera = bpy.context.object
point(scene.camera, (5, 0, .45))
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = 19.8
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x = 840
scene.render.resolution_y = 600
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 87
scene.render.filepath = sys.argv[sys.argv.index("--") + 1]
bpy.ops.render.render(write_still=True)
