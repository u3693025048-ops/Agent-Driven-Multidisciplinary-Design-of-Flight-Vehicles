import FreeCAD as App, Mesh, Part, os
src = r"C:\Users\Lenovo\Desktop\SCI2\code\crm\out\crm_wing.step"
dst = r"C:\Users\Lenovo\Desktop\SCI2\code\crm\out\crm_wing_naca.stl"
shape = Part.read(src)
mesh = Mesh.Mesh(shape.tessellate(0.15))
mesh.write(dst)
print("STL written", os.path.getsize(dst))
