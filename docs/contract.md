# Engine Contract v1 (三端一致契约)
引擎入口: design(input: DesignInput) -> DesignOutput (JSON, schemaVersion=1)
DesignInput: {schemaVersion, scenario, targetVoltageV, targetCapacityAh, loadCurrentA, quantity,
 enclosure:{innerWidthMm,innerDepthMm,innerHeightMm,shape:"rect"|"l-shape"|"t-shape",extensionWidthMm,extensionDepthMm},
 cell:{id,name,chemistry,form:"cylindrical"|"prismatic",diameterMm?,widthMm?,depthMm?,heightMm,capacityAh,nominalVoltageV,weightG,priceCny,internalResistanceMohm,capacitanceF?},
 series, parallel, arrangement:"straight"|"staggered", cellGapMm,
 busbar:{material:"copper"|"nickel"|"nickel-plated-steel"|"copper-nickel"|"aluminum",widthMm,thicknessMm},
 bracket:{enabled,wallMm,heightMm,pricePerCellCny}, marginMm}
DesignOutput: {schemaVersion, engineVersion, ok, cells:[{index,seriesIndex,parallelIndex,xMm,zMm,yMm,polarity}],
 metrics:{cellCount,voltageV,capacityAh,energyKwh,packWidthMm,packDepthMm,packHeightMm,weightKg,costCny,unitPriceCny},
 marginsMm:{left,right,front,back,top,bottom},
 busbarSegments:[{id,fromCell,toCell,kind:"series"|"parallel"|"main-positive"|"main-negative",lengthMm,currentA,voltageDropMv,temperatureRiseC,status:"pass"|"warn"|"fail"}],
 balanceLeads:[{pin,label,cellIndex,expectedVoltageV}],
 checks:[{id,category:"assembly"|"structure"|"electrical"|"wiring"|"drawing",status:"pass"|"warn"|"fail",title,detail,fix?}],
 bom:[{name,spec,quantity,unit,unitPriceCny,amountCny,source:"owned"|"purchase"}],
 quote:{tiers:[{quantity,unitPriceCny,totalCny,marginPct}],missingItems:[string]},
 wiring:{svg:string}, exports:{dxf:string,stl:string,bomCsv:string,reportHtml:string,busbarTemplateHtml:string,projectJson:string}}
另: reverse(input)->candidates; bestFit; currentSelection(currentA,series)->{wireAwg,connector,stripAdvice}; pinout(series,cellVoltage)
