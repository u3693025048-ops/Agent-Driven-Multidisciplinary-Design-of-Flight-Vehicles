@echo off
REM Copy to env.cmd, edit the paths for the target machine, then run: call env.cmd
REM Only the tools you actually use need to be set.

set OPENMODELICA_HOME=D:\Software\OpenModelica
set OMC_BIN=%OPENMODELICA_HOME%\bin\omc.exe

REM Parametric geometry / meshing / CFD
set FREECAD_CMD=C:\Program Files\FreeCAD\bin\freecadcmd.exe
set GMSH_EXE=C:\Program Files\gmsh\gmsh.exe
set SU2_RUN=C:\SU2\bin\SU2_CFD.exe

REM MATLAB / JSBSim / Blender
set MATLAB_BIN=C:\Program Files\MATLAB\R2024b\bin\matlab.exe
set JSBSIM_BIN=C:\JSBSim\bin\JSBSim.exe
set BLENDER_EXE=C:\Program Files\Blender Foundation\Blender\blender.exe

echo Environment variables set for this shell.
