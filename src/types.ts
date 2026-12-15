export type StudioModel = 'small' | 'medium' | 'large';
export type StudioBackground = 'white' | 'transparent';

export interface ProcessResult {
  ok: true;
  url: string;
  display_url: string;
  data_url: string;
  cutout_data_url: string;
  source_data_url: string;
  elapsed_seconds: number;
  width: number;
  height: number;
  original_width: number;
  original_height: number;
  size_bytes: number;
  mime_type: 'image/jpeg' | 'image/png';
  model: StudioModel;
  edge_refined: boolean;
  hosted: 'imgbb' | 'studio';
}
