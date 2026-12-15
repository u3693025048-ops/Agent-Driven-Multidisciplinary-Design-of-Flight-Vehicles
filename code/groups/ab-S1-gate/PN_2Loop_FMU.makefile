# FIXME: before you push into master...
RUNTIMEDIR=E:/software/OpenModelica/include/omc/c/
#COPY_RUNTIMEFILES=$(FMI_ME_OBJS:%= && (OMCFILE=% && cp $(RUNTIMEDIR)/$$OMCFILE.c $$OMCFILE.c))

fmu:
	rm -f 151.fmutmp/sources/PN_2Loop_init.xml
	cp -a "E:/software/OpenModelica/share/omc/runtime/c/fmi/buildproject/"* 151.fmutmp/sources
	cp -a PN_2Loop_FMU.libs 151.fmutmp/sources/

