import { init, use } from 'echarts/core';
import { BarChart, BoxplotChart, FunnelChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart } from 'echarts/charts';
import {
  AriaComponent, DataZoomInsideComponent, GridComponent, LegendComponent, MarkAreaComponent,
  MarkLineComponent, MarkPointComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent,
} from 'echarts/components';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';

use([
  CanvasRenderer, SVGRenderer, BarChart, BoxplotChart, FunnelChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart,
  GridComponent, TooltipComponent, LegendComponent, DataZoomInsideComponent, RadarComponent,
  MarkAreaComponent, MarkLineComponent, MarkPointComponent, VisualMapContinuousComponent, AriaComponent,
]);

export { init };
