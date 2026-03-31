export type ChartDrawingType = 'horizontal-line' | 'rectangle' | 'trend-line';

export interface ChartDrawingPoint {
  logical: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  type: ChartDrawingType;
  points: ChartDrawingPoint[];
}
