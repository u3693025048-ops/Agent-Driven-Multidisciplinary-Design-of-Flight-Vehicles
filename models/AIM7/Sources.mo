within AIM7;
package Sources "sources"
  model FixedTarget "fixed target"
    import Modelica.Blocks.Interfaces.RealOutput;
    parameter Real xyz[3] = {20000, 0, 6500};
    RealOutput tgt[3] annotation(Placement(transformation(extent={{90,-10},{110,10}})));
  equation
    tgt = xyz;
    annotation(
      Icon(coordinateSystem(preserveAspectRatio=false, extent={{-100,-100},{100,100}}),
        graphics={Rectangle(extent={{-100,-100},{100,100}}, lineColor={0,0,127},
            fillColor={255,255,255}, fillPattern=FillPattern.Solid),
          Bitmap(fileName="modelica://AIM7/Resources/Images/target.png",
            extent={{-80,-50},{80,80}}),
          Text(extent={{-96,-96},{96,-62}}, textColor={0,0,127},
            textString="%name")}),
      Diagram(coordinateSystem(preserveAspectRatio=false, extent={{ -100,-100},{100,100}})));
  end FixedTarget;
end Sources;
